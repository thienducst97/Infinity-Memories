package api

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/store"
)

func userCanUsePrivacyScopes(u *store.User) bool {
	if u == nil {
		return false
	}
	if u.Role == "admin" || u.Role == "super_admin" {
		return true
	}
	return u.Tier != nil && u.Tier.AllowPrivacyScopes
}

func (s *Server) handleExploreAgents(w http.ResponseWriter, r *http.Request) {
	agentType := strings.TrimSpace(r.URL.Query().Get("type"))
	list, err := s.store.ListPublicAgentsByType(r.Context(), agentType, 36)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"agents": list})
}

func (s *Server) handleGetPublicAgent(w http.ResponseWriter, r *http.Request) {
	slug := chi.URLParam(r, "slug")
	a, err := s.store.GetAgentBySlug(r.Context(), slug)
	if errors.Is(err, store.ErrNotFound) {
		a, err = s.store.GetAgentByID(r.Context(), slug)
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "Memory profile not found")
		return
	}
	u := auth.UserFromContext(r.Context())
	isOwner := u != nil && (u.ID == a.UserID || u.Role == "admin" || u.Role == "super_admin")
	if a.Visibility == "private" && !isOwner {
		writeError(w, http.StatusForbidden, "This memory profile is private")
		return
	}
	if !isOwner {
		a.AccessCode = ""
	}
	anchors, _ := s.store.ListMemoryAnchors(r.Context(), a.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"agent":    a,
		"is_owner": isOwner,
		"anchors":  anchors,
	})
}

func (s *Server) handleListMyAgents(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	list, err := s.store.ListUserAgents(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"agents": list})
}

func (s *Server) handleCreateAgent(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	cnt, _ := s.store.CountUserAgents(r.Context(), u.ID)
	if u.Tier != nil && cnt >= u.Tier.MaxAgents {
		writeError(w, http.StatusForbidden, fmt.Sprintf("Your %s plan includes up to %d memory profiles. Upgrade to add more.", u.Tier.Name, u.Tier.MaxAgents))
		return
	}

	var req store.Agent
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if strings.TrimSpace(req.FullName) == "" {
		writeError(w, http.StatusBadRequest, "Please enter a name for this profile")
		return
	}
	if req.CreatorWallet != "" && !isValidCKBAddress(req.CreatorWallet) {
		writeError(w, http.StatusBadRequest, "Creator payout wallet must be a valid CKB address (ckt1...)")
		return
	}
	if req.IsPaid && req.PriceCKBShannons <= 0 && req.PriceSUSDBase <= 0 {
		writeError(w, http.StatusBadRequest, "Paid profiles need at least a SUSD or CKB price")
		return
	}
	if req.IsPaid && strings.TrimSpace(req.CreatorWallet) == "" && isValidCKBAddress(u.WalletAddress) {
		req.CreatorWallet = u.WalletAddress
	}
	req.AccessCode = strings.TrimSpace(req.AccessCode)
	if req.AccessCode != "" && !userCanUsePrivacyScopes(u) {
		writeError(w, http.StatusForbidden, "Family privacy codes require a Memory Keeper or Eternal plan. Upgrade to enable private circle locks.")
		return
	}
	if u.Role != "admin" && u.Role != "super_admin" {
		req.PlatformFeeBps = s.store.GetDefaultPlatformFeeBps(r.Context())
	} else if req.PlatformFeeBps <= 0 || req.PlatformFeeBps > 5000 {
		req.PlatformFeeBps = s.store.GetDefaultPlatformFeeBps(r.Context())
	}
	req.UserID = u.ID
	created, err := s.store.CreateAgent(r.Context(), &req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"agent": created})
}

func (s *Server) handleGetAgent(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	if a.UserID != u.ID && u.Role != "admin" && u.Role != "super_admin" {
		writeError(w, http.StatusForbidden, "You do not have permission to edit this profile")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"agent": a})
}

func (s *Server) handleUpdateAgent(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	existing, err := s.store.GetAgentByID(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	if existing.UserID != u.ID {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}
	var req store.Agent
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if req.CreatorWallet != "" && !isValidCKBAddress(req.CreatorWallet) {
		writeError(w, http.StatusBadRequest, "Creator payout wallet must be a valid CKB address (ckt1...)")
		return
	}
	if req.IsPaid && req.PriceCKBShannons <= 0 && req.PriceSUSDBase <= 0 {
		writeError(w, http.StatusBadRequest, "Paid profiles need at least a SUSD or CKB price")
		return
	}
	req.ID = id
	req.UserID = u.ID
	if strings.TrimSpace(req.FullName) == "" {
		req.FullName = existing.FullName
	}
	if req.AvatarHue == "" {
		req.AvatarHue = existing.AvatarHue
	}
	if req.Visibility == "" {
		req.Visibility = existing.Visibility
	}
	if req.AgentType == "" {
		req.AgentType = existing.AgentType
	}
	req.AccessCode = strings.TrimSpace(req.AccessCode)
	if req.AccessCode != "" && req.AccessCode != strings.TrimSpace(existing.AccessCode) && !userCanUsePrivacyScopes(u) {
		writeError(w, http.StatusForbidden, "Family privacy codes require a Memory Keeper or Eternal plan. Upgrade to enable private circle locks.")
		return
	}
	if u.Role != "admin" && u.Role != "super_admin" {
		req.PlatformFeeBps = existing.PlatformFeeBps
	} else if req.PlatformFeeBps < 0 || req.PlatformFeeBps > 5000 {
		req.PlatformFeeBps = existing.PlatformFeeBps
	}
	updated, err := s.store.UpdateAgent(r.Context(), &req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"agent": updated})
}

func (s *Server) handleDeleteAgent(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if err := s.store.DeleteAgent(r.Context(), id, u.ID); err != nil {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	s.memory.InvalidateAgent(id)
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleExportAgent(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	mems, _ := s.store.ListMemories(r.Context(), a.ID, nil)
	rels, _ := s.store.ListRelationships(r.Context(), a.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"schema":        "infinity-memories/vault-v1",
		"agent":         a,
		"relationships": rels,
		"memories":      mems,
	})
}

// --- Memories ---

func (s *Server) handleListMemories(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || (a.UserID != u.ID && u.Role != "admin" && u.Role != "super_admin") {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	mems, err := s.store.ListMemories(r.Context(), a.ID, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"memories": mems})
}

func (s *Server) handleCreateMemory(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	cnt, _ := s.store.CountUserMemories(r.Context(), u.ID)
	if u.Tier != nil && cnt >= u.Tier.MaxMemories {
		writeError(w, http.StatusForbidden, fmt.Sprintf("You reached the %d memory limit on your %s plan. Upgrade to save more.", u.Tier.MaxMemories, u.Tier.Name))
		return
	}

	var req store.Memory
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if strings.TrimSpace(req.RawContent) == "" {
		writeError(w, http.StatusBadRequest, "Memory content cannot be empty")
		return
	}
	if (req.PrivacyScope == "family" || req.PrivacyScope == "friends") && !userCanUsePrivacyScopes(u) {
		req.PrivacyScope = "public"
	}
	req.AgentID = a.ID
	saved, err := s.memory.DistillAndEmbed(r.Context(), u.ID, &req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"memory": saved})
}

func (s *Server) handleBulkMemories(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	var req struct {
		Text         string `json:"text"`
		PrivacyScope string `json:"privacy_scope"`
		Category     string `json:"category"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if (req.PrivacyScope == "family" || req.PrivacyScope == "friends") && !userCanUsePrivacyScopes(u) {
		req.PrivacyScope = "public"
	}
	parts := strings.Split(strings.ReplaceAll(req.Text, "\r\n", "\n"), "\n\n")
	cnt, _ := s.store.CountUserMemories(r.Context(), u.ID)
	maxMems := 50
	if u.Tier != nil {
		maxMems = u.Tier.MaxMemories
	}

	var created []store.Memory
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if len([]rune(p)) < 15 {
			continue
		}
		if cnt+len(created) >= maxMems {
			break
		}
		m := &store.Memory{
			AgentID:      a.ID,
			Category:     req.Category,
			RawContent:   p,
			PrivacyScope: req.PrivacyScope,
			Importance:   6,
		}
		if saved, err := s.memory.DistillAndEmbed(r.Context(), u.ID, m); err == nil {
			created = append(created, *saved)
		}
	}
	writeJSON(w, http.StatusCreated, map[string]any{"created": len(created), "memories": created})
}

func (s *Server) handleUpdateMemory(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	memID, err := strconv.ParseInt(chi.URLParam(r, "memID"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Invalid memory ID")
		return
	}
	var req store.Memory
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if (req.PrivacyScope == "family" || req.PrivacyScope == "friends") && !userCanUsePrivacyScopes(u) {
		req.PrivacyScope = "public"
	}
	req.ID = memID
	req.AgentID = a.ID
	updated, err := s.store.UpdateMemory(r.Context(), &req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.memory.InvalidateAgent(a.ID)
	// Text changed: refresh its vector so semantic recall matches the new content.
	if err := s.memory.ReembedMemory(r.Context(), updated); err != nil {
		slog.Warn("re-embed updated memory failed (will retry at next startup)", "memory_id", updated.ID, "err", err)
	}
	writeJSON(w, http.StatusOK, map[string]any{"memory": updated})
}

func (s *Server) handleDeleteMemory(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	memID, err := strconv.ParseInt(chi.URLParam(r, "memID"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Invalid memory ID")
		return
	}
	if err := s.store.DeleteMemory(r.Context(), a.ID, memID); err != nil {
		writeError(w, http.StatusNotFound, "Memory not found")
		return
	}
	s.memory.InvalidateAgent(a.ID)
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleInterviewQuestion(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	var req struct {
		Chapter string `json:"chapter"`
	}
	_ = decodeJSON(r, &req)
	q, err := s.memory.NextInterviewQuestion(r.Context(), u.ID, a, req.Chapter)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"question": q, "chapter": req.Chapter})
}

// --- Relationships ---

func (s *Server) handleListRelationships(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	list, err := s.store.ListRelationships(r.Context(), a.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"relationships": list})
}

func (s *Server) handleCreateRelationship(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	var req store.Relationship
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if strings.TrimSpace(req.PersonName) == "" {
		writeError(w, http.StatusBadRequest, "Please enter a name for this person")
		return
	}
	req.AgentID = a.ID
	created, err := s.store.CreateRelationship(r.Context(), &req)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"relationship": created})
}

func (s *Server) handleDeleteRelationship(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	_ = s.store.DeleteRelationship(r.Context(), a.ID, chi.URLParam(r, "relID"))
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}
