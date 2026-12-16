package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/memory"
	"infinity_memories/backend/internal/store"
)

func (s *Server) handleCreateSession(w http.ResponseWriter, r *http.Request) {
	agentID := chi.URLParam(r, "id")
	a, err := s.store.GetAgentByID(r.Context(), agentID)
	if err != nil {
		a, err = s.store.GetAgentBySlug(r.Context(), agentID)
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "Memory profile not found")
		return
	}

	u := auth.UserFromContext(r.Context())
	isOwner := u != nil && (u.ID == a.UserID || u.Role == "admin" || u.Role == "super_admin")
	if a.Visibility == "private" && !isOwner {
		writeError(w, http.StatusForbidden, "This memory profile is set to private")
		return
	}

	var req struct {
		VisitorName     string `json:"visitor_name"`
		VisitorRelation string `json:"visitor_relation"`
		RequestedScope  string `json:"requested_scope"`
		AccessCode      string `json:"access_code"`
	}
	_ = decodeJSON(r, &req)

	allowedScope := "public"
	if isOwner {
		allowedScope = "private"
		if req.RequestedScope != "" {
			allowedScope = req.RequestedScope
		}
	} else if req.RequestedScope == "family" || req.RequestedScope == "friends" {
		// Require access code for family/friends scopes if configured on the profile
		expectedCode := strings.TrimSpace(a.AccessCode)
		providedCode := strings.TrimSpace(req.AccessCode)
		if expectedCode == "" || strings.EqualFold(providedCode, expectedCode) {
			allowedScope = req.RequestedScope
		} else if providedCode == "" {
			writeError(w, http.StatusForbidden, "Please enter the family access code to unlock this circle")
			return
		} else {
			writeError(w, http.StatusForbidden, "Incorrect access code. Please check with the profile owner.")
			return
		}
	}

	sess := &store.Session{
		AgentID:         a.ID,
		VisitorName:     req.VisitorName,
		VisitorRelation: req.VisitorRelation,
		AllowedScope:    allowedScope,
	}
	if u != nil {
		sess.UserID = u.ID
		if sess.VisitorName == "" {
			sess.VisitorName = u.DisplayName
		}
	}
	created, err := s.store.CreateSession(r.Context(), sess)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"session": created})
}

func (s *Server) handleListAgentSessions(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	list, err := s.store.ListAgentSessions(r.Context(), a.ID, "")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": list})
}

func (s *Server) handleListMessages(w http.ResponseWriter, r *http.Request) {
	sessID := chi.URLParam(r, "sessionID")
	msgs, err := s.store.ListMessages(r.Context(), sessID, 80)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

func (s *Server) handleChatSSE(w http.ResponseWriter, r *http.Request) {
	sessID := chi.URLParam(r, "sessionID")
	sess, err := s.store.GetSession(r.Context(), sessID)
	if err != nil {
		writeError(w, http.StatusNotFound, "Conversation session not found")
		return
	}
	a, err := s.store.GetAgentByID(r.Context(), sess.AgentID)
	if err != nil {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	owner, err := s.store.GetUserByID(r.Context(), a.UserID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Profile owner not found")
		return
	}

	// Quota check based on authenticated caller or agent owner's tier
	caller := auth.UserFromContext(r.Context())

	// Paid Expert Agent paywall enforcement (allows owner, admins, active pass holders, and configured free preview messages)
	if a.IsPaid {
		access := s.buildAgentAccessStatus(r.Context(), a, caller, sess.ID)
		if !access.HasAccess && access.PreviewUsed >= access.FreePreviewMessages {
			writeJSON(w, http.StatusPaymentRequired, map[string]any{
				"error":                 "Your free preview messages with this expert have ended. Unlock full access to continue asking questions.",
				"payment_required":      true,
				"agent_id":              a.ID,
				"free_preview_messages": access.FreePreviewMessages,
				"preview_used":          access.PreviewUsed,
				"access":                access,
			})
			return
		}
	}

	quotaUser := owner
	if caller != nil {
		quotaUser = caller
	}
	if quotaUser.Tier != nil {
		dailyUsed, _ := s.store.CountUserDailyMessages(r.Context(), quotaUser.ID)
		if dailyUsed >= quotaUser.Tier.DailyMessages {
			writeError(w, http.StatusTooManyRequests, fmt.Sprintf("Daily limit of %d conversations reached for the %s plan.", quotaUser.Tier.DailyMessages, quotaUser.Tier.Name))
			return
		}
	}

	var req struct {
		Message string `json:"message"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Message) == "" {
		writeError(w, http.StatusBadRequest, "Message cannot be empty")
		return
	}

	history, _ := s.store.ListMessages(r.Context(), sess.ID, 16)
	_, _ = s.store.AddMessage(r.Context(), &store.Message{
		SessionID: sess.ID,
		Role:      "user",
		Content:   strings.TrimSpace(req.Message),
	})

	model := s.claude.DefaultModel()
	if owner.Tier != nil && owner.Tier.ClaudeModel != "" {
		model = owner.Tier.ClaudeModel
	}

	// Setup SSE response headers
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	flusher, ok := w.(http.Flusher)

	sendEvent := func(event string, payload any) error {
		b, _ := json.Marshal(payload)
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, string(b)); err != nil {
			return err
		}
		if ok {
			flusher.Flush()
		}
		return nil
	}

	res, err := s.memory.ChatStream(r.Context(), a, sess, history, strings.TrimSpace(req.Message), model, memory.StreamCallbacks{
		OnRecall: func(refs []store.RecalledRef) error {
			return sendEvent("recall", map[string]any{"memories": refs})
		},
		OnMood: func(mood string) error {
			return sendEvent("mood", map[string]string{"mood": mood})
		},
		OnDelta: func(text string) error {
			return sendEvent("delta", map[string]string{"text": text})
		},
	})
	if err != nil {
		_ = sendEvent("error", map[string]string{"error": err.Error()})
		return
	}

	savedMsg, _ := s.store.AddMessage(r.Context(), &store.Message{
		SessionID:        sess.ID,
		Role:             "assistant",
		Content:          res.Content,
		Mood:             res.Mood,
		Recalled:         res.Recalled,
		InputTokens:      res.Usage.InputTokens,
		OutputTokens:     res.Usage.OutputTokens,
		CacheReadTokens:  res.Usage.CacheReadInputTokens,
		CacheWriteTokens: res.Usage.CacheCreationInputTokens,
		ModelUsed:        res.Model,
	})

	_ = s.store.RecordUsage(r.Context(), store.UsageEvent{
		UserID:           quotaUser.ID,
		AgentID:          a.ID,
		EventType:        "chat",
		Model:            res.Model,
		InputTokens:      res.Usage.InputTokens,
		OutputTokens:     res.Usage.OutputTokens,
		CacheReadTokens:  res.Usage.CacheReadInputTokens,
		CacheWriteTokens: res.Usage.CacheCreationInputTokens,
	})

	if sess.MessageCount+2 >= 14 && (sess.MessageCount+2)%6 == 0 {
		go s.memory.SummarizeSessionAsync(owner.ID, a.ID, sess.ID)
	}

	_ = sendEvent("done", map[string]any{
		"message":   savedMsg,
		"usage":     res.Usage,
		"model":     res.Model,
		"demo_mode": res.DemoMode,
	})
}

// --- Voice (ElevenLabs + Web Speech fallback) ---

func (s *Server) handleVoiceStatus(w http.ResponseWriter, r *http.Request) {
	enabled := s.voice != nil && s.voice.Enabled()
	out := map[string]any{
		"elevenlabs_enabled": enabled,
		"fallback":           "web_speech",
	}
	if enabled {
		if voices, err := s.voice.ListVoices(r.Context()); err == nil {
			out["voices"] = voices
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleVoiceTTS(w http.ResponseWriter, r *http.Request) {
	var req struct {
		AgentID string `json:"agent_id"`
		Text    string `json:"text"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Text) == "" {
		writeError(w, http.StatusBadRequest, "Missing text to speak")
		return
	}

	// Check if ElevenLabs is available AND agent owner's tier allows voice
	useEleven := s.voice != nil && s.voice.Enabled()
	voiceID := ""
	if req.AgentID != "" {
		if a, err := s.store.GetAgentByID(r.Context(), req.AgentID); err == nil {
			voiceID = a.VoiceID
			if owner, err := s.store.GetUserByID(r.Context(), a.UserID); err == nil {
				if owner.Tier != nil && !owner.Tier.AllowVoice {
					useEleven = false
				}
			}
		}
	}

	if !useEleven {
		w.Header().Set("X-Voice-Mode", "web-speech")
		writeJSON(w, http.StatusOK, map[string]any{
			"mode":   "web_speech",
			"reason": "Using built-in browser voice (free)",
		})
		return
	}

	audio, ct, err := s.voice.Synthesize(r.Context(), voiceID, req.Text)
	if err != nil {
		// Graceful fallback to browser Web Speech if ElevenLabs quota fails
		w.Header().Set("X-Voice-Mode", "web-speech")
		writeJSON(w, http.StatusOK, map[string]any{
			"mode":   "web_speech",
			"reason": "Custom voice temporarily unavailable; using browser voice: " + err.Error(),
		})
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("X-Voice-Mode", "elevenlabs")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(audio)
}

func (s *Server) handleCloneVoice(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	if u.Tier != nil && !u.Tier.AllowVoice {
		writeError(w, http.StatusForbidden, "Personal voice cloning requires the Memory Keeper or Eternal plan")
		return
	}
	if s.voice == nil || !s.voice.Enabled() {
		writeError(w, http.StatusServiceUnavailable, "Custom voice service is not configured on this server (standard browser voice remains available)")
		return
	}
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "Audio file is too large (max 16 MB)")
		return
	}
	file, header, err := r.FormFile("sample")
	if err != nil {
		writeError(w, http.StatusBadRequest, "Please upload a voice sample (.mp3 / .wav / .webm)")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(file)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	voiceName := strings.TrimSpace(r.FormValue("voice_name"))
	if voiceName == "" {
		voiceName = a.FullName + " Voice"
	}
	voiceID, err := s.voice.CloneVoice(r.Context(), voiceName, "Infinity Memories voice clone for "+a.FullName, header.Filename, data)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Voice cloning failed: "+err.Error())
		return
	}
	_ = s.store.UpdateAgentVoice(r.Context(), a.ID, u.ID, voiceID, voiceName)
	writeJSON(w, http.StatusOK, map[string]any{
		"voice_id":   voiceID,
		"voice_name": voiceName,
	})
}
