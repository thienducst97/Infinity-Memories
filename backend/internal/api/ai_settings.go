package api

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/claude"
	"infinity_memories/backend/internal/embedder"
	"infinity_memories/backend/internal/store"
)

// platform_settings keys for admin-selected AI models. When unset, .env values apply.
const (
	settingDefaultModel   = "ai_default_model"
	settingFastModel      = "ai_fast_model"
	settingChatEffort     = "ai_chat_effort"
	settingEmbeddingModel = "ai_embedding_model"
)

type modelOption struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	Description string `json:"description"`
	Price       string `json:"price,omitempty"`
}

var claudeModelCatalog = []modelOption{
	{ID: "claude-opus-5-5", Label: "Claude Opus 5.5", Description: "Deepest, most faithful persona voice. Recommended default.", Price: "$4 / $20 per 1M tokens"},
	{ID: "claude-sonnet-5-5", Label: "Claude Sonnet 5.5", Description: "Fast and capable; half the cost of Opus.", Price: "$2 / $10 per 1M tokens"},
	{ID: "claude-haiku-5-5", Label: "Claude Haiku 5.5", Description: "Cheapest and fastest; good for free plans and background tasks.", Price: "$0.10 / $0.50 per 1M tokens"},
	{ID: "claude-fable-5-2", Label: "Claude Fable 5.2", Description: "Most capable model; premium price, slower replies.", Price: "$8 / $40 per 1M tokens"},
}

var effortCatalog = []modelOption{
	{ID: "low", Label: "Low", Description: "Quickest, cheapest replies."},
	{ID: "medium", Label: "Medium", Description: "Balanced depth and speed. Recommended."},
	{ID: "high", Label: "High", Description: "Thinks longer before replying; costs more."},
	{ID: "xhigh", Label: "Extra high", Description: "Very thorough; noticeably slower."},
}

var embeddingCatalog = []modelOption{
	{ID: "voyage-4-large", Label: "Voyage 4 Large", Description: "Best retrieval quality in the Voyage 4 family.", Price: "$0.12 per 1M tokens"},
	{ID: "voyage-4", Label: "Voyage 4", Description: "Balanced quality and cost.", Price: "$0.06 per 1M tokens"},
	{ID: "voyage-4-lite", Label: "Voyage 4 Lite", Description: "Lowest cost and latency."},
	{ID: "voyage-multilingual-2", Label: "Voyage Multilingual 2", Description: "Previous-generation multilingual model (2024)."},
}

var modelIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._@:-]{2,80}$`)

func inCatalog(list []modelOption, id string) bool {
	for _, o := range list {
		if o.ID == id {
			return true
		}
	}
	return false
}

func validEffort(e string) bool {
	for _, o := range effortCatalog {
		if o.ID == e {
			return true
		}
	}
	return e == "max"
}

type switchableEmbedder interface {
	SetModel(model string)
	Probe(ctx context.Context, model string) error
}

// ApplyStoredAISettings loads admin-chosen models from the database at startup.
func ApplyStoredAISettings(ctx context.Context, st *store.Store, cl *claude.Client, emb embedder.Embedder) {
	cl.SetModels(st.GetPlatformSetting(ctx, settingDefaultModel, ""), st.GetPlatformSetting(ctx, settingFastModel, ""))
	if e := st.GetPlatformSetting(ctx, settingChatEffort, ""); validEffort(e) {
		cl.SetChatEffort(e)
	}
	if m := st.GetPlatformSetting(ctx, settingEmbeddingModel, ""); m != "" {
		if se, ok := emb.(switchableEmbedder); ok {
			se.SetModel(m)
		}
	}
}

func (s *Server) aiSettingsPayload(ctx context.Context) map[string]any {
	embModel := ""
	if s.embedder != nil {
		embModel = s.embedder.Model()
	}
	pending := 0
	if s.embedder != nil && s.embedder.Enabled() {
		pending, _ = s.store.CountMemoriesNeedingEmbedding(ctx, embModel)
	}
	return map[string]any{
		"settings": map[string]string{
			"default_model":   s.claude.DefaultModel(),
			"fast_model":      s.claude.FastModel(),
			"chat_effort":     s.claude.ChatEffort(),
			"embedding_model": embModel,
		},
		"env_defaults": map[string]string{
			"default_model":   s.cfg.ClaudeModel,
			"fast_model":      s.cfg.ClaudeFastModel,
			"chat_effort":     s.cfg.ClaudeEffort,
			"embedding_model": s.cfg.VoyageModel,
		},
		"catalog": map[string]any{
			"claude_models":    claudeModelCatalog,
			"efforts":          effortCatalog,
			"embedding_models": embeddingCatalog,
		},
		"status": map[string]any{
			"claude_enabled":             s.claude.Enabled(),
			"voyage_enabled":             s.embedder != nil && s.embedder.Enabled(),
			"memories_pending_embedding": pending,
			"reindex_running":            s.memory.ReindexRunning(),
		},
	}
}

func (s *Server) handleAdminGetAISettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.aiSettingsPayload(r.Context()))
}

// checkClaudeModel validates the format and, when an API key is configured,
// confirms the model exists for this key.
func (s *Server) checkClaudeModel(ctx context.Context, model string) error {
	if !modelIDPattern.MatchString(model) {
		return fmt.Errorf("invalid model ID %q", model)
	}
	if !s.claude.Enabled() {
		// Without a key the ID cannot be verified; only allow listed models so a
		// typo cannot silently break chat once a key is added.
		if !inCatalog(claudeModelCatalog, model) {
			return fmt.Errorf("cannot verify custom model %q without ANTHROPIC_API_KEY; choose a listed model", model)
		}
		return nil
	}
	cctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	return s.claude.CheckModel(cctx, model)
}

func (s *Server) handleAdminUpdateAISettings(w http.ResponseWriter, r *http.Request) {
	admin := auth.UserFromContext(r.Context())
	var req struct {
		DefaultModel   *string `json:"default_model"`
		FastModel      *string `json:"fast_model"`
		ChatEffort     *string `json:"chat_effort"`
		EmbeddingModel *string `json:"embedding_model"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid settings payload")
		return
	}
	ctx := r.Context()
	changes := map[string]string{}

	// Validate everything first so a bad value changes nothing.
	for _, f := range []struct {
		key string
		val *string
		cur string
	}{
		{settingDefaultModel, req.DefaultModel, s.claude.DefaultModel()},
		{settingFastModel, req.FastModel, s.claude.FastModel()},
	} {
		if f.val == nil {
			continue
		}
		v := strings.TrimSpace(*f.val)
		if v == f.cur {
			continue
		}
		if err := s.checkClaudeModel(ctx, v); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		changes[f.key] = v
	}
	if req.ChatEffort != nil {
		v := strings.ToLower(strings.TrimSpace(*req.ChatEffort))
		if !validEffort(v) {
			writeError(w, http.StatusBadRequest, "Effort must be low, medium, high, xhigh or max")
			return
		}
		if v != s.claude.ChatEffort() {
			changes[settingChatEffort] = v
		}
	}
	if req.EmbeddingModel != nil {
		v := strings.TrimSpace(*req.EmbeddingModel)
		if s.embedder != nil && v != s.embedder.Model() {
			se, ok := s.embedder.(switchableEmbedder)
			if !ok {
				writeError(w, http.StatusBadRequest, "Embedding model cannot be changed at runtime")
				return
			}
			if !modelIDPattern.MatchString(v) {
				writeError(w, http.StatusBadRequest, fmt.Sprintf("invalid model ID %q", v))
				return
			}
			if !s.embedder.Enabled() && !inCatalog(embeddingCatalog, v) {
				writeError(w, http.StatusBadRequest, fmt.Sprintf("cannot verify custom embedding model %q without VOYAGE_API_KEY; choose a listed model", v))
				return
			}
			pctx, cancel := context.WithTimeout(ctx, 20*time.Second)
			err := se.Probe(pctx, v)
			cancel()
			if err != nil {
				writeError(w, http.StatusBadRequest, "Embedding model check failed: "+err.Error())
				return
			}
			changes[settingEmbeddingModel] = v
		}
	}

	for k, v := range changes {
		if err := s.store.SetPlatformSetting(ctx, k, v); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	s.claude.SetModels(changes[settingDefaultModel], changes[settingFastModel])
	if v, ok := changes[settingChatEffort]; ok {
		s.claude.SetChatEffort(v)
	}
	if v, ok := changes[settingEmbeddingModel]; ok {
		s.embedder.(switchableEmbedder).SetModel(v)
		// Memory text is untouched; only vectors are rebuilt for the new model.
		s.memory.StartReindex()
	}
	if len(changes) > 0 {
		slog.Info("AI model settings updated", "by", admin.ID, "changes", changes)
		_ = s.store.AddAuditLog(ctx, admin.ID, "admin_update_ai_models", "platform_settings", "ai_models", changes)
	}
	writeJSON(w, http.StatusOK, s.aiSettingsPayload(ctx))
}

func (s *Server) handleAdminReindexEmbeddings(w http.ResponseWriter, r *http.Request) {
	if s.embedder == nil || !s.embedder.Enabled() {
		writeError(w, http.StatusBadRequest, "VOYAGE_API_KEY is not configured")
		return
	}
	s.memory.StartReindex()
	writeJSON(w, http.StatusOK, s.aiSettingsPayload(r.Context()))
}
