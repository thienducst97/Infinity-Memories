package api

import (
	"errors"
	"net/http"
	"strings"

	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/store"
)

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email       string `json:"email"`
		DisplayName string `json:"display_name"`
		Password    string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	if !strings.Contains(req.Email, "@") || len(req.Email) < 5 {
		writeError(w, http.StatusBadRequest, "Please enter a valid email address")
		return
	}
	if len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "Password must be at least 6 characters")
		return
	}
	if req.DisplayName == "" {
		req.DisplayName = strings.Split(req.Email, "@")[0]
	}

	if _, err := s.store.GetUserByEmail(r.Context(), req.Email); err == nil {
		writeError(w, http.StatusConflict, "This email is already registered")
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not secure password")
		return
	}
	u, err := s.store.CreateUser(r.Context(), req.Email, req.DisplayName, hash)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not create account: "+err.Error())
		return
	}
	tok, err := s.auth.SignToken(u)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not start sign-in session")
		return
	}
	auth.SetAuthCookie(w, tok, r.TLS != nil)
	writeJSON(w, http.StatusCreated, map[string]any{"user": u, "token": tok})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	u, err := s.store.GetUserByEmail(r.Context(), req.Email)
	if err != nil || strings.TrimSpace(u.PasswordHash) == "" || !auth.CheckPassword(u.PasswordHash, req.Password) {
		writeError(w, http.StatusUnauthorized, "Incorrect email or password")
		return
	}
	if u.Status != "active" {
		writeError(w, http.StatusForbidden, "Your account is currently suspended")
		return
	}
	tok, err := s.auth.SignToken(u)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not start session")
		return
	}
	auth.SetAuthCookie(w, tok, r.TLS != nil)
	writeJSON(w, http.StatusOK, map[string]any{"user": u, "token": tok})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	auth.ClearAuthCookie(w)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleWalletLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		WalletAddress string `json:"wallet_address"`
		DisplayName   string `json:"display_name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	req.WalletAddress = strings.TrimSpace(req.WalletAddress)
	if !isValidCKBAddress(req.WalletAddress) {
		writeError(w, http.StatusBadRequest, "Please connect a valid CKB address (ckt1...)")
		return
	}

	isNew := false
	u, err := s.store.GetUserByWallet(r.Context(), req.WalletAddress)
	if errors.Is(err, store.ErrNotFound) {
		u, err = s.store.CreateWalletUser(r.Context(), req.WalletAddress, req.DisplayName)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "Could not start wallet session: "+err.Error())
			return
		}
		isNew = true
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if u.Status != "active" {
		writeError(w, http.StatusForbidden, "Your account is currently suspended")
		return
	}
	tok, err := s.auth.SignToken(u)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not start wallet session")
		return
	}
	auth.SetAuthCookie(w, tok, r.TLS != nil)
	writeJSON(w, http.StatusOK, map[string]any{"user": u, "token": tok, "is_new": isNew})
}

func (s *Server) handleLinkAccount(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		Email       string `json:"email"`
		DisplayName string `json:"display_name"`
		Password    string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	if !strings.Contains(req.Email, "@") || len(req.Email) < 5 || strings.HasSuffix(req.Email, store.WalletPlaceholderDomain) {
		writeError(w, http.StatusBadRequest, "Please enter a valid email address")
		return
	}
	if len(req.Password) < 6 {
		writeError(w, http.StatusBadRequest, "Password must be at least 6 characters")
		return
	}
	if req.DisplayName == "" {
		req.DisplayName = u.DisplayName
		if strings.HasPrefix(req.DisplayName, "Explorer ") {
			req.DisplayName = strings.Split(req.Email, "@")[0]
		}
	}
	if existing, err := s.store.GetUserByEmail(r.Context(), req.Email); err == nil && existing.ID != u.ID {
		writeError(w, http.StatusConflict, "This email is already registered to another account")
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not secure password")
		return
	}
	if err := s.store.LinkEmailAccount(r.Context(), u.ID, req.Email, req.DisplayName, hash); err != nil {
		writeError(w, http.StatusInternalServerError, "Could not link email account: "+err.Error())
		return
	}
	updated, err := s.store.GetUserByID(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	tok, err := s.auth.SignToken(updated)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not refresh sign-in session")
		return
	}
	auth.SetAuthCookie(w, tok, r.TLS != nil)
	writeJSON(w, http.StatusOK, map[string]any{"user": updated, "token": tok})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	agentsCnt, _ := s.store.CountUserAgents(r.Context(), u.ID)
	memsCnt, _ := s.store.CountUserMemories(r.Context(), u.ID)
	dailyCnt, _ := s.store.CountUserDailyMessages(r.Context(), u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"user": u,
		"usage": map[string]int{
			"agents_used":         agentsCnt,
			"memories_used":       memsCnt,
			"daily_messages_used": dailyCnt,
		},
	})
}

func (s *Server) handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	u := auth.UserFromContext(r.Context())
	var req struct {
		DisplayName   string `json:"display_name"`
		WalletAddress string `json:"wallet_address"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request payload")
		return
	}
	if strings.TrimSpace(req.DisplayName) == "" {
		req.DisplayName = u.DisplayName
	}
	req.WalletAddress = strings.TrimSpace(req.WalletAddress)
	if u.IsWalletOnly && req.WalletAddress == "" {
		writeError(w, http.StatusBadRequest, "Link an email & password before unlinking your primary CKB wallet")
		return
	}
	if req.WalletAddress != "" && !isValidCKBAddress(req.WalletAddress) {
		writeError(w, http.StatusBadRequest, "Please connect or enter a valid CKB address (ckt1...)")
		return
	}
	if req.WalletAddress != "" {
		if owner, err := s.store.GetUserByWallet(r.Context(), req.WalletAddress); err == nil && owner.ID != u.ID {
			writeError(w, http.StatusConflict, "This CKB wallet is already linked to another account")
			return
		}
	}
	if err := s.store.UpdateUserProfile(r.Context(), u.ID, req.DisplayName, req.WalletAddress); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	updated, err := s.store.GetUserByID(r.Context(), u.ID)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": updated})
}

func (s *Server) handleListPublicTiers(w http.ResponseWriter, r *http.Request) {
	tiers, err := s.store.ListTiers(r.Context(), true)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tiers": tiers})
}
