package api

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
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

func (s *Server) handleListMyPayments(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	list, err := s.store.ListPaymentOrders(r.Context(), u.ID, 50)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"orders": list})
}

func (s *Server) handleCreatePaymentOrder(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		TargetTierID  string `json:"target_tier_id"`
		Asset         string `json:"asset"` // CKB | SUSD
		SenderAddress string `json:"sender_address"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	tier, err := s.store.GetTier(r.Context(), req.TargetTierID)
	if err != nil || !tier.IsActive {
		writeError(w, http.StatusNotFound, "Plan not found")
		return
	}

	asset := strings.ToUpper(strings.TrimSpace(req.Asset))
	var amount int64
	switch asset {
	case "CKB":
		amount = tier.PriceCKBShannons
	case "SUSD":
		amount = tier.PriceSUSDBase
	default:
		writeError(w, http.StatusBadRequest, "Only CKB and SUSD Testnet payments are supported")
		return
	}
	if amount <= 0 {
		writeError(w, http.StatusBadRequest, "This plan is free or has no price set for "+asset)
		return
	}

	order, err := s.store.CreatePaymentOrder(r.Context(), &store.PaymentOrder{
		UserID:          u.ID,
		TargetTierID:    tier.ID,
		Asset:           asset,
		AmountBase:      amount,
		TreasuryAddress: s.effectiveTreasury(),
		SenderAddress:   strings.TrimSpace(req.SenderAddress),
		Status:          "pending",
		ExpiresAt:       time.Now().UTC().Add(30 * time.Minute),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if req.SenderAddress != "" {
		_ = s.store.UpdateUserWallet(r.Context(), u.ID, req.SenderAddress)
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"order":              order,
		"susd_script":        ckb.SUSDTestnet,
		"susd_cell_dep_type": ckb.SUSDCellDepTypeID,
		"explorer_tx_prefix": s.cfg.CKBExplorerTx,
	})
}

func (s *Server) handleVerifyPaymentOrder(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	orderID := chi.URLParam(r, "orderID")
	order, err := s.store.GetPaymentOrder(r.Context(), orderID)
	if err != nil {
		writeError(w, http.StatusNotFound, "Payment order not found")
		return
	}
	if order.UserID != u.ID && u.Role != "admin" && u.Role != "super_admin" {
		writeError(w, http.StatusForbidden, "You do not have permission to verify this order")
		return
	}

	var req struct {
		TxHash        string `json:"tx_hash"`
		SenderAddress string `json:"sender_address"`
	}
	_ = decodeJSON(r, &req)
	txHash := strings.TrimSpace(req.TxHash)
	if txHash == "" {
		txHash = order.TxHash
	}
	if !strings.HasPrefix(txHash, "0x") || len(txHash) != 66 {
		writeError(w, http.StatusBadRequest, "Invalid transaction hash (expected 0x followed by 64 hex characters)")
		return
	}

	updated, vr, err := s.verifyAndApplyOrder(r, order, txHash, req.SenderAddress, u.ID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"order":        updated,
		"verification": vr,
	})
}

func (s *Server) verifyAndApplyOrder(r *http.Request, order *store.PaymentOrder, txHash, senderAddr, actorID string) (*store.PaymentOrder, *ckb.VerifyPaymentResult, error) {
	if order.Status == "confirmed" {
		return order, &ckb.VerifyPaymentResult{Found: true, TxStatus: "committed", Committed: true, MeetsExpected: true, ReceivedBase: uint64(order.AmountBase)}, nil
	}
	// Anti-replay: ensure tx_hash isn't already bound to a different order
	if existing, err := s.store.GetPaymentOrderByTxHash(r.Context(), txHash); err == nil && existing.ID != order.ID {
		return nil, nil, errors.New("This transaction has already been used for another order")
	}

	vr, err := s.ckb.VerifyPayment(r.Context(), txHash, order.TreasuryAddress, order.Asset, uint64(order.AmountBase))
	if err != nil {
		return nil, nil, fmt.Errorf("Could not reach CKB Testnet RPC: %w", err)
	}

	if !vr.Found {
		_ = s.store.UpdatePaymentOrderTx(r.Context(), order.ID, txHash, senderAddr, "unknown", "confirming", vr.ErrorReason, nil)
		updated, _ := s.store.GetPaymentOrder(r.Context(), order.ID)
		return updated, vr, nil
	}

	if !vr.MeetsExpected {
		_ = s.store.UpdatePaymentOrderTx(r.Context(), order.ID, txHash, senderAddr, vr.TxStatus, "failed", vr.ErrorReason, nil)
		updated, _ := s.store.GetPaymentOrder(r.Context(), order.ID)
		return updated, vr, nil
	}

	if !vr.Committed {
		_ = s.store.UpdatePaymentOrderTx(r.Context(), order.ID, txHash, senderAddr, vr.TxStatus, "confirming", "", nil)
		updated, _ := s.store.GetPaymentOrder(r.Context(), order.ID)
		return updated, vr, nil
	}

	// Committed & meets amount -> upgrade user tier!
	now := time.Now().UTC()
	tier, err := s.store.GetTier(r.Context(), order.TargetTierID)
	if err != nil {
		return nil, vr, err
	}
	days := tier.DurationDays
	if days <= 0 {
		days = 30
	}
	exp := now.Add(time.Duration(days) * 24 * time.Hour)

	if err := s.store.UpdatePaymentOrderTx(r.Context(), order.ID, txHash, senderAddr, "committed", "confirmed", "", &now); err != nil {
		return nil, vr, err
	}
	if err := s.store.UpdateUserTier(r.Context(), order.UserID, tier.ID, &exp); err != nil {
		return nil, vr, err
	}
	_ = s.store.AddAuditLog(r.Context(), actorID, "payment_confirmed_tier_upgraded", "payment_order", order.ID, map[string]any{
		"user_id": order.UserID,
		"tier_id": tier.ID,
		"asset":   order.Asset,
		"amount":  order.AmountBase,
		"tx_hash": txHash,
	})
	updated, _ := s.store.GetPaymentOrder(r.Context(), order.ID)
	return updated, vr, nil
}

// --- On-Chain Soul Anchor (CKB L1 "INFM" || sha256) ---

func (s *Server) handleListAnchors(w http.ResponseWriter, r *http.Request) {
	anchors, err := s.store.ListMemoryAnchors(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"anchors": anchors})
}

func (s *Server) handleCreateAnchor(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	if u.Tier != nil && !u.Tier.AllowAnchor && u.Role != "admin" && u.Role != "super_admin" {
		writeError(w, http.StatusForbidden, "Permanent CKB memory sealing is available on the Eternal plan")
		return
	}
	if s.anchorer == nil {
		writeError(w, http.StatusServiceUnavailable, "CKB anchor wallet is not configured on this server yet")
		return
	}
	a, err := s.store.GetAgentByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil || a.UserID != u.ID {
		writeError(w, http.StatusNotFound, "Profile not found")
		return
	}
	mems, err := s.store.ListMemories(r.Context(), a.ID, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Build canonical JSON snapshot of memories
	type canonMem struct {
		ID           int64    `json:"id"`
		Category     string   `json:"category"`
		Timeframe    string   `json:"timeframe"`
		Title        string   `json:"title"`
		Summary      string   `json:"summary"`
		RawContent   string   `json:"raw_content"`
		PrivacyScope string   `json:"privacy_scope"`
		People       []string `json:"people"`
	}
	cMems := make([]canonMem, 0, len(mems))
	for _, m := range mems {
		cMems = append(cMems, canonMem{
			ID:           m.ID,
			Category:     m.Category,
			Timeframe:    m.Timeframe,
			Title:        m.Title,
			Summary:      m.Summary,
			RawContent:   m.RawContent,
			PrivacyScope: m.PrivacyScope,
			People:       m.People,
		})
	}
	bundle := map[string]any{
		"schema":       "infinity-memories/soul-anchor-v1",
		"agent_id":     a.ID,
		"full_name":    a.FullName,
		"birth_year":   a.BirthYear,
		"anchored_at":  time.Now().UTC().Format(time.RFC3339),
		"memory_count": len(cMems),
		"memories":     cMems,
	}
	bundleBytes, _ := json.Marshal(bundle)
	sum := sha256.Sum256(bundleBytes)
	shaHex := hex.EncodeToString(sum[:])

	txHash, status, err := s.anchorer.Anchor(r.Context(), shaHex)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Could not seal on CKB Testnet: "+err.Error())
		return
	}
	saved, err := s.store.CreateMemoryAnchor(r.Context(), &store.MemoryAnchor{
		AgentID:     a.ID,
		UserID:      u.ID,
		SHA256Hash:  shaHex,
		TxHash:      txHash,
		MemoryCount: len(cMems),
		Status:      status,
		BundleJSON:  string(bundleBytes),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	_ = s.store.AddAuditLog(r.Context(), u.ID, "memory_anchored_ckb", "agent", a.ID, map[string]any{
		"tx_hash": txHash, "sha256": shaHex, "memory_count": len(cMems),
	})
	writeJSON(w, http.StatusCreated, map[string]any{"anchor": saved})
}

func (s *Server) handleVerifyAnchor(w http.ResponseWriter, r *http.Request) {
	txHash := chi.URLParam(r, "txHash")
	shaHex := r.URL.Query().Get("sha256")
	if shaHex == "" {
		writeError(w, http.StatusBadRequest, "Missing sha256 parameter")
		return
	}
	want, err := ckb.AnchorPayload(shaHex)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.ckb.GetTransaction(r.Context(), txHash)
	if err != nil || res == nil || res.Transaction == nil {
		writeJSON(w, http.StatusOK, map[string]any{"match": false, "tx_found": false})
		return
	}
	wantHex := "0x" + hex.EncodeToString(want)
	matched := false
	for _, od := range res.Transaction.OutputsData {
		if strings.EqualFold(od, wantHex) {
			matched = true
			break
		}
	}
	status := "unknown"
	if res.TxStatus != nil {
		status = res.TxStatus.Status
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"match":     matched && status == "committed",
		"tx_found":  true,
		"tx_status": status,
	})
}
