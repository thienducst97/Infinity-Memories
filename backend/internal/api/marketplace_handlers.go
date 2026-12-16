package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/ckb"
	"infinity_memories/backend/internal/store"
)

type AgentAccessStatus struct {
	AgentID                  string           `json:"agent_id"`
	AgentType                string           `json:"agent_type"`
	Domain                   string           `json:"domain"`
	IsPaid                   bool             `json:"is_paid"`
	HasAccess                bool             `json:"has_access"`
	IsOwner                  bool             `json:"is_owner"`
	RequiresLogin            bool             `json:"requires_login"`
	Pass                     *store.AgentPass `json:"pass,omitempty"`
	FreePreviewMessages      int              `json:"free_preview_messages"`
	PreviewUsed              int              `json:"preview_used"`
	PreviewRemaining         int              `json:"preview_remaining"`
	PriceCKBShannons         int64            `json:"price_ckb_shannons"`
	PriceSUSDBase            int64            `json:"price_susd_base"`
	AccessDurationDays       int              `json:"access_duration_days"`
	PlatformFeeBps           int              `json:"platform_fee_bps"`
	CreatorShareBps          int              `json:"creator_share_bps"`
	CreatorWallet            string           `json:"creator_wallet"`
	TreasuryAddress          string           `json:"treasury_address"`
	SupportsOnchainSplitCKB  bool             `json:"supports_onchain_split_ckb"`
	SupportsOnchainSplitSUSD bool             `json:"supports_onchain_split_susd"`
}

func (s *Server) resolveCreatorWallet(ctx context.Context, a *store.Agent) string {
	w := strings.TrimSpace(a.CreatorWallet)
	if w != "" {
		return w
	}
	if owner, err := s.store.GetUserByID(ctx, a.UserID); err == nil && owner != nil {
		return strings.TrimSpace(owner.WalletAddress)
	}
	return ""
}

func isValidCKBAddress(addr string) bool {
	addr = strings.TrimSpace(addr)
	if addr == "" {
		return false
	}
	_, _, err := ckb.DecodeAddress(addr)
	return err == nil
}

func computeRevenueSplit(totalBase int64, feeBps int) (creatorShare, platformFee int64) {
	if feeBps < 0 {
		feeBps = 0
	}
	if feeBps > 5000 {
		feeBps = 5000
	}
	platformFee = (totalBase * int64(feeBps)) / 10000
	creatorShare = totalBase - platformFee
	return creatorShare, platformFee
}

func canOnchainSplit(asset, creatorWallet string, creatorShare, platformFee int64) bool {
	if !isValidCKBAddress(creatorWallet) || creatorShare <= 0 || platformFee <= 0 {
		return false
	}
	if strings.ToUpper(asset) == "CKB" {
		return creatorShare >= ckb.MinCKBCellShannons && platformFee >= ckb.MinCKBCellShannons
	}
	return strings.ToUpper(asset) == "SUSD"
}

func (s *Server) buildAgentAccessStatus(ctx context.Context, a *store.Agent, caller *store.User, sessionID string) AgentAccessStatus {
	feeBps := a.PlatformFeeBps
	if feeBps < 0 || feeBps > 5000 {
		feeBps = s.store.GetDefaultPlatformFeeBps(ctx)
	}
	creatorWallet := s.resolveCreatorWallet(ctx, a)
	ckbCreator, ckbPlatform := computeRevenueSplit(a.PriceCKBShannons, feeBps)
	susdCreator, susdPlatform := computeRevenueSplit(a.PriceSUSDBase, feeBps)

	isOwner := caller != nil && (caller.ID == a.UserID || caller.Role == "admin" || caller.Role == "super_admin")
	var pass *store.AgentPass
	if caller != nil {
		if p, err := s.store.GetActiveAgentPass(ctx, a.ID, caller.ID); err == nil {
			pass = p
		}
	}
	hasAccess := !a.IsPaid || isOwner || pass != nil

	used := 0
	if sessionID != "" {
		used, _ = s.store.CountSessionUserMessages(ctx, sessionID)
	}
	remaining := a.FreePreviewMessages - used
	if remaining < 0 {
		remaining = 0
	}

	return AgentAccessStatus{
		AgentID:                  a.ID,
		AgentType:                a.AgentType,
		Domain:                   a.Domain,
		IsPaid:                   a.IsPaid,
		HasAccess:                hasAccess,
		IsOwner:                  isOwner,
		RequiresLogin:            a.IsPaid && !hasAccess && caller == nil,
		Pass:                     pass,
		FreePreviewMessages:      a.FreePreviewMessages,
		PreviewUsed:              used,
		PreviewRemaining:         remaining,
		PriceCKBShannons:         a.PriceCKBShannons,
		PriceSUSDBase:            a.PriceSUSDBase,
		AccessDurationDays:       a.AccessDurationDays,
		PlatformFeeBps:           feeBps,
		CreatorShareBps:          10000 - feeBps,
		CreatorWallet:            creatorWallet,
		TreasuryAddress:          s.effectiveTreasury(),
		SupportsOnchainSplitCKB:  a.PriceCKBShannons > 0 && canOnchainSplit("CKB", creatorWallet, ckbCreator, ckbPlatform),
		SupportsOnchainSplitSUSD: a.PriceSUSDBase > 0 && canOnchainSplit("SUSD", creatorWallet, susdCreator, susdPlatform),
	}
}

func (s *Server) handleGetAgentAccess(w http.ResponseWriter, r *http.Request) {
	idOrSlug := chi.URLParam(r, "id")
	a, err := s.store.GetAgentByID(r.Context(), idOrSlug)
	if errors.Is(err, store.ErrNotFound) {
		a, err = s.store.GetAgentBySlug(r.Context(), idOrSlug)
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	caller := auth.UserFromContext(r.Context())
	isOwner := caller != nil && (caller.ID == a.UserID || caller.Role == "admin" || caller.Role == "super_admin")
	if a.Visibility == "private" && !isOwner {
		writeError(w, http.StatusForbidden, "This profile is private")
		return
	}
	status := s.buildAgentAccessStatus(r.Context(), a, caller, strings.TrimSpace(r.URL.Query().Get("session_id")))
	writeJSON(w, http.StatusOK, map[string]any{"access": status})
}

func (s *Server) handleCreateAgentAccessOrder(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	idOrSlug := chi.URLParam(r, "id")
	a, err := s.store.GetAgentByID(r.Context(), idOrSlug)
	if errors.Is(err, store.ErrNotFound) {
		a, err = s.store.GetAgentBySlug(r.Context(), idOrSlug)
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "Expert profile not found")
		return
	}
	if !a.IsPaid {
		writeError(w, http.StatusBadRequest, "This profile is already free to chat with")
		return
	}
	if a.UserID == u.ID {
		writeError(w, http.StatusBadRequest, "You already have full access to your own profile")
		return
	}

	var req struct {
		Asset         string `json:"asset"`
		SenderAddress string `json:"sender_address"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	asset := strings.ToUpper(strings.TrimSpace(req.Asset))
	var totalBase int64
	switch asset {
	case "CKB":
		totalBase = a.PriceCKBShannons
	case "SUSD":
		totalBase = a.PriceSUSDBase
	default:
		writeError(w, http.StatusBadRequest, "Please select SUSD or CKB")
		return
	}
	if totalBase <= 0 {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("This expert does not accept %s pricing yet", asset))
		return
	}

	feeBps := a.PlatformFeeBps
	if feeBps < 0 || feeBps > 5000 {
		feeBps = s.store.GetDefaultPlatformFeeBps(r.Context())
	}
	creatorShare, platformFee := computeRevenueSplit(totalBase, feeBps)
	creatorWallet := s.resolveCreatorWallet(r.Context(), a)
	splitMode := "platform_ledger"
	payoutStatus := "unpaid"
	if canOnchainSplit(asset, creatorWallet, creatorShare, platformFee) {
		splitMode = "onchain_split"
		payoutStatus = "direct_paid"
	}

	order, err := s.store.CreateAgentAccessOrder(r.Context(), &store.AgentAccessOrder{
		AgentID:          a.ID,
		BuyerUserID:      u.ID,
		CreatorUserID:    a.UserID,
		Asset:            asset,
		TotalAmountBase:  totalBase,
		CreatorShareBase: creatorShare,
		PlatformFeeBase:  platformFee,
		FeeBps:           feeBps,
		SplitMode:        splitMode,
		CreatorWallet:    creatorWallet,
		TreasuryAddress:  s.effectiveTreasury(),
		SenderAddress:    req.SenderAddress,
		Status:           "pending",
		PayoutStatus:     payoutStatus,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"order":               order,
		"explorer_url_prefix": s.cfg.CKBExplorerTx,
	})
}

func (s *Server) handleVerifyAgentAccessOrder(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	orderID := chi.URLParam(r, "orderID")
	order, err := s.store.GetAgentAccessOrder(r.Context(), orderID)
	if err != nil {
		writeError(w, http.StatusNotFound, "Access order not found")
		return
	}
	if order.BuyerUserID != u.ID && u.Role != "admin" && u.Role != "super_admin" {
		writeError(w, http.StatusForbidden, "You do not have permission to verify this order")
		return
	}
	if order.Status == "confirmed" {
		pass, _ := s.store.GetActiveAgentPass(r.Context(), order.AgentID, order.BuyerUserID)
		writeJSON(w, http.StatusOK, map[string]any{"order": order, "pass": pass, "verified": true})
		return
	}

	var req struct {
		TxHash        string `json:"tx_hash"`
		SenderAddress string `json:"sender_address"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	txHash := strings.TrimSpace(req.TxHash)
	if txHash == "" {
		txHash = order.TxHash
	}
	if !strings.HasPrefix(txHash, "0x") || len(txHash) != 66 {
		writeError(w, http.StatusBadRequest, "Invalid CKB transaction hash (expected 0x + 64 hex characters)")
		return
	}

	// Prevent tx_hash replay across both access orders and subscription orders
	if existing, err := s.store.GetAgentAccessOrderByTxHash(r.Context(), txHash); err == nil && existing.ID != order.ID {
		writeError(w, http.StatusConflict, "This transaction hash has already been used for another order")
		return
	}
	if existingSub, err := s.store.GetPaymentOrderByTxHash(r.Context(), txHash); err == nil && existingSub != nil {
		writeError(w, http.StatusConflict, "This transaction hash was already used for a subscription order")
		return
	}

	var found, committed, meetsExpected bool
	var txStatus, errReason string

	if order.SplitMode == "onchain_split" && order.CreatorWallet != "" {
		vr, err := s.ckb.VerifySplitPayment(
			r.Context(), txHash, order.CreatorWallet, order.TreasuryAddress,
			order.Asset, uint64(order.CreatorShareBase), uint64(order.PlatformFeeBase),
		)
		if err != nil {
			writeError(w, http.StatusBadGateway, "Unable to query CKB Testnet RPC: "+err.Error())
			return
		}
		found, committed, meetsExpected = vr.Found, vr.Committed, vr.MeetsExpected
		txStatus, errReason = vr.TxStatus, vr.ErrorReason
	} else {
		vr, err := s.ckb.VerifyPayment(r.Context(), txHash, order.TreasuryAddress, order.Asset, uint64(order.TotalAmountBase))
		if err != nil {
			writeError(w, http.StatusBadGateway, "Unable to query CKB Testnet RPC: "+err.Error())
			return
		}
		found, committed, meetsExpected = vr.Found, vr.Committed, vr.MeetsExpected
		txStatus, errReason = vr.TxStatus, vr.ErrorReason
	}

	if !found {
		_ = s.store.UpdateAgentAccessOrderTx(r.Context(), order.ID, txHash, req.SenderAddress, "unknown", "confirming", "", errReason, nil)
		updated, _ := s.store.GetAgentAccessOrder(r.Context(), order.ID)
		writeJSON(w, http.StatusOK, map[string]any{"order": updated, "verified": false, "tx_status": "unknown", "message": errReason})
		return
	}

	if !meetsExpected {
		_ = s.store.UpdateAgentAccessOrderTx(r.Context(), order.ID, txHash, req.SenderAddress, txStatus, "failed", "", errReason, nil)
		updated, _ := s.store.GetAgentAccessOrder(r.Context(), order.ID)
		writeJSON(w, http.StatusBadRequest, map[string]any{"order": updated, "verified": false, "error": errReason})
		return
	}

	if !committed {
		_ = s.store.UpdateAgentAccessOrderTx(r.Context(), order.ID, txHash, req.SenderAddress, txStatus, "confirming", "", "", nil)
		updated, _ := s.store.GetAgentAccessOrder(r.Context(), order.ID)
		writeJSON(w, http.StatusOK, map[string]any{
			"order":     updated,
			"verified":  false,
			"tx_status": txStatus,
			"message":   "Transaction is propagating on CKB Testnet (" + txStatus + "). Please check again in a few seconds.",
		})
		return
	}

	now := time.Now().UTC()
	payoutStatus := "unpaid"
	if order.SplitMode == "onchain_split" {
		payoutStatus = "direct_paid"
	}
	_ = s.store.UpdateAgentAccessOrderTx(r.Context(), order.ID, txHash, req.SenderAddress, "committed", "confirmed", payoutStatus, "", &now)

	durationDays := 30
	if ag, err := s.store.GetAgentByID(r.Context(), order.AgentID); err == nil && ag.AccessDurationDays > 0 {
		durationDays = ag.AccessDurationDays
	}
	pass, _ := s.store.GrantAgentPass(r.Context(), order.AgentID, order.BuyerUserID, order.ID, durationDays)
	if req.SenderAddress != "" {
		_ = s.store.UpdateUserWallet(r.Context(), order.BuyerUserID, req.SenderAddress)
	}
	_ = s.store.AddAuditLog(r.Context(), order.BuyerUserID, "marketplace_access_confirmed", "agent_access_order", order.ID, map[string]any{
		"agent_id":           order.AgentID,
		"asset":              order.Asset,
		"total_amount_base":  order.TotalAmountBase,
		"creator_share_base": order.CreatorShareBase,
		"platform_fee_base":  order.PlatformFeeBase,
		"split_mode":         order.SplitMode,
		"tx_hash":            txHash,
	})

	updated, _ := s.store.GetAgentAccessOrder(r.Context(), order.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"order":    updated,
		"pass":     pass,
		"verified": true,
	})
}

func (s *Server) handleCreatorEarnings(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	earnings, err := s.store.GetCreatorEarnings(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	passes, _ := s.store.ListUserAgentPasses(r.Context(), u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"earnings":                 earnings,
		"active_passes":            passes,
		"default_platform_fee_bps": s.store.GetDefaultPlatformFeeBps(r.Context()),
	})
}

// --- Admin Marketplace & Revenue Split Controls ---

func (s *Server) handleAdminGetSettings(w http.ResponseWriter, r *http.Request) {
	feeBps := s.store.GetDefaultPlatformFeeBps(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"default_platform_fee_bps": feeBps,
		"default_creator_bps":      10000 - feeBps,
		"treasury_address":         s.effectiveTreasury(),
	})
}

func (s *Server) handleAdminUpdateSettings(w http.ResponseWriter, r *http.Request) {
	admin := auth.UserFromContext(r.Context())
	var req struct {
		DefaultPlatformFeeBps int `json:"default_platform_fee_bps"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid settings payload")
		return
	}
	if req.DefaultPlatformFeeBps < 0 || req.DefaultPlatformFeeBps > 5000 {
		writeError(w, http.StatusBadRequest, "Platform fee must be between 0% and 50% (0–5000 bps)")
		return
	}
	if err := s.store.SetDefaultPlatformFeeBps(r.Context(), req.DefaultPlatformFeeBps); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	_ = s.store.AddAuditLog(r.Context(), admin.ID, "admin_update_platform_fee", "platform_settings", "default_platform_fee_bps", map[string]any{
		"default_platform_fee_bps": req.DefaultPlatformFeeBps,
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"default_platform_fee_bps": req.DefaultPlatformFeeBps,
		"default_creator_bps":      10000 - req.DefaultPlatformFeeBps,
	})
}

func (s *Server) handleAdminListMarketplace(w http.ResponseWriter, r *http.Request) {
	orders, err := s.store.ListMarketplaceOrders(r.Context(), "", "", 200)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	feeBps := s.store.GetDefaultPlatformFeeBps(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"orders":                   orders,
		"default_platform_fee_bps": feeBps,
	})
}

func (s *Server) handleAdminMarkPayoutPaid(w http.ResponseWriter, r *http.Request) {
	admin := auth.UserFromContext(r.Context())
	orderID := chi.URLParam(r, "orderID")
	var req struct {
		PayoutTxHash string `json:"payout_tx_hash"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid payload")
		return
	}
	if strings.TrimSpace(req.PayoutTxHash) == "" {
		writeError(w, http.StatusBadRequest, "Please enter a payout transaction hash or settlement reference")
		return
	}
	if err := s.store.MarkAccessOrderPayoutPaid(r.Context(), orderID, req.PayoutTxHash); err != nil {
		writeError(w, http.StatusNotFound, "Confirmed access order not found")
		return
	}
	_ = s.store.AddAuditLog(r.Context(), admin.ID, "admin_mark_creator_payout", "agent_access_order", orderID, map[string]any{
		"payout_tx_hash": strings.TrimSpace(req.PayoutTxHash),
	})
	updated, _ := s.store.GetAgentAccessOrder(r.Context(), orderID)
	writeJSON(w, http.StatusOK, map[string]any{"order": updated})
}
