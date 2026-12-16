package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/ckb"
	"infinity_memories/backend/internal/store"
)

func (s *Server) handleAdminStats(w http.ResponseWriter, r *http.Request) {
	st, err := s.store.GetAdminStats(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Read live Treasury CKB & SUSD balances directly from CKB Testnet RPC with bounded 4s timeout
	treasuryAddr := s.effectiveTreasury()
	var treasuryCKB, treasurySUSD uint64
	if _, lock, err := ckb.DecodeAddress(treasuryAddr); err == nil {
		rpcCtx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		if capVal, err := s.ckb.GetCellsCapacity(rpcCtx, lock); err == nil {
			treasuryCKB = capVal
		}
		if susdVal, err := s.ckb.GetSUSDBalance(rpcCtx, lock); err == nil {
			treasurySUSD = susdVal
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"stats":                 st,
		"treasury_address":      treasuryAddr,
		"treasury_ckb_shannons": treasuryCKB,
		"treasury_susd_base":    treasurySUSD,
		"anchor_address":        s.anchorAddress(),
		"claude_enabled":        s.claude.Enabled(),
		"voyage_enabled":        s.embedder != nil && s.embedder.Enabled(),
		"elevenlabs_enabled":    s.voice != nil && s.voice.Enabled(),
	})
}

func (s *Server) handleAdminListTiers(w http.ResponseWriter, r *http.Request) {
	tiers, err := s.store.ListTiers(r.Context(), false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tiers": tiers})
}

func (s *Server) handleAdminUpsertTier(w http.ResponseWriter, r *http.Request) {
	admin := auth.UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	var req store.Tier
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	req.ID = id
	// Empty model = use the platform default chosen in the AI Models tab.
	req.ClaudeModel = strings.TrimSpace(req.ClaudeModel)
	if req.ClaudeModel != "" {
		prev := ""
		if cur, err := s.store.GetTier(r.Context(), id); err == nil {
			prev = cur.ClaudeModel
		}
		if req.ClaudeModel != prev {
			if err := s.checkClaudeModel(r.Context(), req.ClaudeModel); err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
		}
	}
	if err := s.store.UpsertTier(r.Context(), req); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	_ = s.store.AddAuditLog(r.Context(), admin.ID, "admin_upsert_tier", "tier", id, req)
	updated, _ := s.store.GetTier(r.Context(), id)
	writeJSON(w, http.StatusOK, map[string]any{"tier": updated})
}

func (s *Server) handleAdminListUsers(w http.ResponseWriter, r *http.Request) {
	search := r.URL.Query().Get("q")
	users, err := s.store.ListUsers(r.Context(), search)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func (s *Server) handleAdminUpdateUser(w http.ResponseWriter, r *http.Request) {
	admin := auth.UserFromContext(r.Context())
	targetID := chi.URLParam(r, "id")
	existing, err := s.store.GetUserByID(r.Context(), targetID)
	if err != nil {
		writeError(w, http.StatusNotFound, "User not found")
		return
	}
	var req struct {
		Role       string `json:"role"`
		TierID     string `json:"tier_id"`
		Status     string `json:"status"`
		ExtendDays int    `json:"extend_days"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if req.Role == "" {
		req.Role = existing.Role
	}
	if req.TierID == "" {
		req.TierID = existing.TierID
	}
	if req.Status == "" {
		req.Status = existing.Status
	}
	exp := existing.TierExpiresAt
	if req.ExtendDays > 0 {
		t := time.Now().UTC().Add(time.Duration(req.ExtendDays) * 24 * time.Hour)
		exp = &t
	}
	if err := s.store.AdminUpdateUser(r.Context(), targetID, req.Role, req.TierID, req.Status, exp); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	_ = s.store.AddAuditLog(r.Context(), admin.ID, "admin_update_user", "user", targetID, req)
	updated, _ := s.store.GetUserByID(r.Context(), targetID)
	writeJSON(w, http.StatusOK, map[string]any{"user": updated})
}

func (s *Server) handleAdminListPayments(w http.ResponseWriter, r *http.Request) {
	orders, err := s.store.ListPaymentOrders(r.Context(), "", 200)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"orders": orders})
}

func (s *Server) handleAdminReverifyPayment(w http.ResponseWriter, r *http.Request) {
	admin := auth.UserFromContext(r.Context())
	order, err := s.store.GetPaymentOrder(r.Context(), chi.URLParam(r, "orderID"))
	if err != nil {
		writeError(w, http.StatusNotFound, "Payment order not found")
		return
	}
	if order.TxHash == "" {
		writeError(w, http.StatusBadRequest, "This order does not have a transaction hash yet")
		return
	}
	updated, vr, err := s.verifyAndApplyOrder(r, order, order.TxHash, order.SenderAddress, admin.ID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"order": updated, "verification": vr})
}

func (s *Server) handleAdminAuditLogs(w http.ResponseWriter, r *http.Request) {
	logs, err := s.store.ListAuditLogs(r.Context(), 100)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": logs})
}
