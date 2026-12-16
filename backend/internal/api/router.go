package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/ckb"
	"infinity_memories/backend/internal/claude"
	"infinity_memories/backend/internal/config"
	"infinity_memories/backend/internal/embedder"
	"infinity_memories/backend/internal/memory"
	"infinity_memories/backend/internal/store"
	"infinity_memories/backend/internal/voice"
	"infinity_memories/backend/web"
)

type Server struct {
	cfg      config.Config
	store    *store.Store
	auth     *auth.Manager
	claude   *claude.Client
	embedder embedder.Embedder
	memory   *memory.Engine
	voice    *voice.Client
	ckb      *ckb.Client
	anchorer *ckb.Anchorer
}

func NewServer(
	cfg config.Config,
	st *store.Store,
	au *auth.Manager,
	cl *claude.Client,
	emb embedder.Embedder,
	mem *memory.Engine,
	vc *voice.Client,
	ckbClient *ckb.Client,
	anchorer *ckb.Anchorer,
) *Server {
	return &Server{
		cfg:      cfg,
		store:    st,
		auth:     au,
		claude:   cl,
		embedder: emb,
		memory:   mem,
		voice:    vc,
		ckb:      ckbClient,
		anchorer: anchorer,
	}
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Logger)
	r.Use(s.corsMiddleware)

	r.Route("/api", func(api chi.Router) {
		api.Use(s.auth.OptionalAuth)

		// Health & Public config
		api.Get("/health", s.handleHealth)
		api.Get("/tiers", s.handleListPublicTiers)
		api.Get("/explore", s.handleExploreAgents)
		api.Get("/p/{slug}", s.handleGetPublicAgent)

		// Auth
		api.Post("/auth/register", s.handleRegister)
		api.Post("/auth/login", s.handleLogin)
		api.Post("/auth/wallet", s.handleWalletLogin)
		api.Post("/auth/logout", s.handleLogout)

		// Public-capable chat & voice (respects agent visibility & owner permissions)
		api.Get("/agents/{id}/access", s.handleGetAgentAccess)
		api.Post("/agents/{id}/sessions", s.handleCreateSession)
		api.Get("/sessions/{sessionID}/messages", s.handleListMessages)
		api.Post("/sessions/{sessionID}/chat", s.handleChatSSE)
		api.Get("/voice/status", s.handleVoiceStatus)
		api.Post("/voice/tts", s.handleVoiceTTS)
		api.Get("/agents/{id}/anchors", s.handleListAnchors)
		api.Get("/anchors/{txHash}/verify", s.handleVerifyAnchor)

		// Authenticated User Routes
		api.Group(func(pr chi.Router) {
			pr.Use(s.auth.RequireAuth)

			pr.Get("/auth/me", s.handleMe)
			pr.Put("/auth/profile", s.handleUpdateProfile)
			pr.Post("/auth/link-account", s.handleLinkAccount)

			// Agents
			pr.Get("/agents", s.handleListMyAgents)
			pr.Post("/agents", s.handleCreateAgent)
			pr.Get("/agents/{id}", s.handleGetAgent)
			pr.Put("/agents/{id}", s.handleUpdateAgent)
			pr.Delete("/agents/{id}", s.handleDeleteAgent)
			pr.Get("/agents/{id}/sessions", s.handleListAgentSessions)
			pr.Post("/agents/{id}/interview/question", s.handleInterviewQuestion)
			pr.Get("/agents/{id}/export", s.handleExportAgent)

			// Memories
			pr.Get("/agents/{id}/memories", s.handleListMemories)
			pr.Post("/agents/{id}/memories", s.handleCreateMemory)
			pr.Post("/agents/{id}/memories/bulk", s.handleBulkMemories)
			pr.Put("/agents/{id}/memories/{memID}", s.handleUpdateMemory)
			pr.Delete("/agents/{id}/memories/{memID}", s.handleDeleteMemory)

			// Relationships
			pr.Get("/agents/{id}/relationships", s.handleListRelationships)
			pr.Post("/agents/{id}/relationships", s.handleCreateRelationship)
			pr.Delete("/agents/{id}/relationships/{relID}", s.handleDeleteRelationship)

			// Voice cloning
			pr.Post("/agents/{id}/voice/clone", s.handleCloneVoice)

			// On-chain Memory Anchoring
			pr.Post("/agents/{id}/anchors", s.handleCreateAnchor)

			// CKB & SUSD Payments
			pr.Get("/payments/orders", s.handleListMyPayments)
			pr.Post("/payments/orders", s.handleCreatePaymentOrder)
			pr.Post("/payments/orders/{orderID}/verify", s.handleVerifyPaymentOrder)

			// Paid Expert Agent Access & Creator Revenue Split
			pr.Post("/agents/{id}/access/orders", s.handleCreateAgentAccessOrder)
			pr.Post("/access-orders/{orderID}/verify", s.handleVerifyAgentAccessOrder)
			pr.Get("/creator/earnings", s.handleCreatorEarnings)
		})

		// Admin Command Center
		api.Route("/admin", func(ar chi.Router) {
			ar.Use(s.auth.RequireAdmin)

			ar.Get("/stats", s.handleAdminStats)
			ar.Get("/tiers", s.handleAdminListTiers)
			ar.Put("/tiers/{id}", s.handleAdminUpsertTier)
			ar.Get("/users", s.handleAdminListUsers)
			ar.Put("/users/{id}", s.handleAdminUpdateUser)
			ar.Get("/payments", s.handleAdminListPayments)
			ar.Post("/payments/{orderID}/reverify", s.handleAdminReverifyPayment)
			ar.Get("/settings", s.handleAdminGetSettings)
			ar.Put("/settings", s.handleAdminUpdateSettings)
			ar.Get("/ai", s.handleAdminGetAISettings)
			ar.Put("/ai", s.handleAdminUpdateAISettings)
			ar.Post("/ai/reindex", s.handleAdminReindexEmbeddings)
			ar.Get("/marketplace", s.handleAdminListMarketplace)
			ar.Post("/marketplace/{orderID}/mark-paid", s.handleAdminMarkPayoutPaid)
			ar.Get("/audit", s.handleAdminAuditLogs)
		})
	})

	// Embedded React SPA for all non-API routes
	r.Handle("/*", web.SPAHandler())
	return r
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	treasury := s.effectiveTreasury()
	writeJSON(w, http.StatusOK, map[string]any{
		"status":                   "ok",
		"service":                  "infinity-memories",
		"time":                     time.Now().UTC(),
		"claude_enabled":           s.claude.Enabled(),
		"voyage_enabled":           s.embedder != nil && s.embedder.Enabled(),
		"elevenlabs_enabled":       s.voice != nil && s.voice.Enabled(),
		"anchor_enabled":           s.anchorer != nil,
		"anchor_address":           s.anchorAddress(),
		"ckb_rpc":                  s.cfg.CKBRPC,
		"ckb_explorer_tx":          s.cfg.CKBExplorerTx,
		"treasury_address":         treasury,
		"susd_script":              ckb.SUSDTestnet,
		"susd_cell_dep_type":       ckb.SUSDCellDepTypeID,
		"susd_faucet":              ckb.SUSDFaucetURL,
		"ckb_faucet":               ckb.CKBFaucetURL,
		"default_platform_fee_bps": s.store.GetDefaultPlatformFeeBps(r.Context()),
	})
}

func (s *Server) effectiveTreasury() string {
	if strings.TrimSpace(s.cfg.TreasuryAddress) != "" {
		return strings.TrimSpace(s.cfg.TreasuryAddress)
	}
	if s.anchorer != nil {
		return s.anchorer.Address
	}
	// Default well-known CKB Testnet demo receiver if none configured yet (admin should configure IM_CKB_TREASURY_ADDRESS)
	return "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg958atl2zdh8jn3ch8lc72nt0cf864ecqdxm9zf"
}

func (s *Server) anchorAddress() string {
	if s.anchorer != nil {
		return s.anchorer.Address
	}
	return ""
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && s.originAllowed(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) originAllowed(origin string) bool {
	for _, o := range s.cfg.CORSOrigins {
		if o == "*" || strings.EqualFold(o, origin) {
			return true
		}
	}
	return false
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4<<20))
	return dec.Decode(dst)
}
