package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"infinity_memories/backend/internal/api"
	"infinity_memories/backend/internal/auth"
	"infinity_memories/backend/internal/ckb"
	"infinity_memories/backend/internal/claude"
	"infinity_memories/backend/internal/config"
	"infinity_memories/backend/internal/embedder"
	"infinity_memories/backend/internal/memory"
	"infinity_memories/backend/internal/store"
	"infinity_memories/backend/internal/voice"
)

func newTestRouter(t *testing.T) (http.Handler, *store.Store) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })

	cfg := config.Load()
	cfg.AnthropicAPIKey = ""
	cfg.VoyageAPIKey = ""
	cfg.ElevenLabsAPIKey = ""
	cfg.AdminEmail = "admin@test.local"
	cfg.AdminPassword = "Password123!"

	if err := st.EnsureAdminUser(context.Background(), cfg.AdminEmail, cfg.AdminPassword); err != nil {
		t.Fatal(err)
	}
	au := auth.NewManager("test-secret", st)
	cl := claude.New("", cfg.ClaudeModel, cfg.ClaudeFastModel)
	em := embedder.NewVoyage("", cfg.VoyageModel)
	me := memory.NewEngine(st, cl, em)
	vc := voice.NewElevenLabs("", "")
	ck := ckb.NewClient(cfg.CKBRPC)

	srv := api.NewServer(cfg, st, au, cl, em, me, vc, ck, nil)
	return srv.Router(), st
}

func doJSON(t *testing.T, h http.Handler, method, path string, body any, token string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestEndToEndFlow(t *testing.T) {
	h, _ := newTestRouter(t)

	// 1. Health & Embedded SPA fallback
	res := doJSON(t, h, http.MethodGet, "/api/health", nil, "")
	if res.Code != http.StatusOK {
		t.Fatalf("health status = %d", res.Code)
	}
	spaRes := doJSON(t, h, http.MethodGet, "/some/spa/route", nil, "")
	if spaRes.Code != http.StatusOK || !strings.Contains(spaRes.Body.String(), "<!doctype html>") {
		t.Fatalf("expected SPA index.html fallback, got %d %s", spaRes.Code, spaRes.Body.String())
	}

	// 2. Register user (starts on free tier)
	reg := doJSON(t, h, http.MethodPost, "/api/auth/register", map[string]string{
		"email":        "user@test.local",
		"display_name": "Loc Tran",
		"password":     "Secret123!",
	}, "")
	if reg.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", reg.Code, reg.Body.String())
	}
	var regOut struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(reg.Body.Bytes(), &regOut)

	// 3. Create Agent #1 (succeeds on free tier: max_agents=1)
	ag1 := doJSON(t, h, http.MethodPost, "/api/agents", map[string]any{
		"full_name":  "Trần Minh",
		"visibility": "public",
		"tagline":    "Người kể chuyện",
	}, regOut.Token)
	if ag1.Code != http.StatusCreated {
		t.Fatalf("create agent 1 failed: %d %s", ag1.Code, ag1.Body.String())
	}
	var agOut struct {
		Agent struct {
			ID string `json:"id"`
		} `json:"agent"`
	}
	_ = json.Unmarshal(ag1.Body.Bytes(), &agOut)

	// 4. Create Agent #2 must be blocked by Free Tier RBAC quota!
	ag2 := doJSON(t, h, http.MethodPost, "/api/agents", map[string]any{"full_name": "Agent 2"}, regOut.Token)
	if ag2.Code != http.StatusForbidden {
		t.Fatalf("expected 403 quota enforcement on 2nd agent, got %d", ag2.Code)
	}

	// 5. Add a memory and chat via SSE
	memRes := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/memories", map[string]any{
		"title":        "Chuyến đi Huế năm 2020",
		"raw_content":  "Năm 2020 tôi đi Huế ăn bún bò và ngắm sông Hương buổi chiều mưa.",
		"privacy_scope": "public",
	}, regOut.Token)
	if memRes.Code != http.StatusCreated {
		t.Fatalf("create memory failed: %d %s", memRes.Code, memRes.Body.String())
	}

	sessRes := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/sessions", map[string]string{
		"visitor_name":     "An",
		"visitor_relation": "Bạn",
		"requested_scope":  "public",
	}, regOut.Token)
	if sessRes.Code != http.StatusCreated {
		t.Fatalf("create session failed: %d", sessRes.Code)
	}
	var sOut struct {
		Session struct {
			ID string `json:"id"`
		} `json:"session"`
	}
	_ = json.Unmarshal(sessRes.Body.Bytes(), &sOut)

	chatRes := doJSON(t, h, http.MethodPost, "/api/sessions/"+sOut.Session.ID+"/chat", map[string]string{
		"message": "Kể nghe chuyện đi Huế đi?",
	}, regOut.Token)
	if chatRes.Code != http.StatusOK || !strings.Contains(chatRes.Body.String(), "event: recall") || !strings.Contains(chatRes.Body.String(), "event: done") {
		t.Fatalf("SSE chat failed: %d %s", chatRes.Code, chatRes.Body.String())
	}

	// 6. Voice TTS gracefully falls back to web_speech when ELEVENLABS_API_KEY is unset
	ttsRes := doJSON(t, h, http.MethodPost, "/api/voice/tts", map[string]string{
		"agent_id": agOut.Agent.ID,
		"text":     "Xin chào",
	}, "")
	if ttsRes.Code != http.StatusOK || ttsRes.Header().Get("X-Voice-Mode") != "web-speech" {
		t.Fatalf("expected web-speech fallback, got %d mode=%s", ttsRes.Code, ttsRes.Header().Get("X-Voice-Mode"))
	}

	// 7. Create SUSD Testnet payment order
	ordRes := doJSON(t, h, http.MethodPost, "/api/payments/orders", map[string]string{
		"target_tier_id": "seeker",
		"asset":          "SUSD",
	}, regOut.Token)
	if ordRes.Code != http.StatusCreated || !strings.Contains(ordRes.Body.String(), "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb") {
		t.Fatalf("create SUSD order failed: %d %s", ordRes.Code, ordRes.Body.String())
	}

	// 8. Admin endpoints reject regular users, accept admin login
	nonAdmin := doJSON(t, h, http.MethodGet, "/api/admin/tiers", nil, regOut.Token)
	if nonAdmin.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin, got %d", nonAdmin.Code)
	}
	adminLogin := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@test.local",
		"password": "Password123!",
	}, "")
	var admOut struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(adminLogin.Body.Bytes(), &admOut)
	admTiers := doJSON(t, h, http.MethodGet, "/api/admin/tiers", nil, admOut.Token)
	if admTiers.Code != http.StatusOK || !strings.Contains(admTiers.Body.String(), "eternal") {
		t.Fatalf("admin tiers failed: %d", admTiers.Code)
	}
	admUsers := doJSON(t, h, http.MethodGet, "/api/admin/users", nil, admOut.Token)
	if admUsers.Code != http.StatusOK || !strings.Contains(admUsers.Body.String(), "user@test.local") {
		t.Fatalf("admin users failed: %d %s", admUsers.Code, admUsers.Body.String())
	}
	admPay := doJSON(t, h, http.MethodGet, "/api/admin/payments", nil, admOut.Token)
	if admPay.Code != http.StatusOK {
		t.Fatalf("admin payments failed: %d", admPay.Code)
	}
	admAudit := doJSON(t, h, http.MethodGet, "/api/admin/audit", nil, admOut.Token)
	if admAudit.Code != http.StatusOK {
		t.Fatalf("admin audit failed: %d", admAudit.Code)
	}
}

func TestExpertMarketplaceAndRevenueSplit(t *testing.T) {
	h, st := newTestRouter(t)

	// 1. Register Expert Creator & Buyer
	creatorReg := doJSON(t, h, http.MethodPost, "/api/auth/register", map[string]string{
		"email":        "expert@test.local",
		"display_name": "Dr. Vance",
		"password":     "Secret123!",
	}, "")
	if creatorReg.Code != http.StatusCreated {
		t.Fatalf("creator register failed: %d", creatorReg.Code)
	}
	var creatorAuth struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(creatorReg.Body.Bytes(), &creatorAuth)

	buyerReg := doJSON(t, h, http.MethodPost, "/api/auth/register", map[string]string{
		"email":        "buyer@test.local",
		"display_name": "Alex Learner",
		"password":     "Secret123!",
	}, "")
	if buyerReg.Code != http.StatusCreated {
		t.Fatalf("buyer register failed: %d", buyerReg.Code)
	}
	var buyerAuth struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(buyerReg.Body.Bytes(), &buyerAuth)

	// 2. Creator creates a Paid Domain Expert Agent with a valid CKB testnet payout address
	creatorWallet := "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg958atl2zdh8jn3ch8lc72nt0cf864ecqdxm9zf"
	expRes := doJSON(t, h, http.MethodPost, "/api/agents", map[string]any{
		"full_name":             "Dr. Vance — Go Systems",
		"visibility":            "public",
		"agent_type":            "expert",
		"domain":                "Go & Distributed Systems",
		"is_paid":               true,
		"price_susd_base":       10_00000000,  // 10 SUSD
		"price_ckb_shannons":    100_00000000, // 100 CKB (20% = 20 CKB < 61 CKB -> platform_ledger)
		"access_duration_days":  30,
		"free_preview_messages": 1,
		"creator_wallet":        creatorWallet,
	}, creatorAuth.Token)
	if expRes.Code != http.StatusCreated {
		t.Fatalf("create expert failed: %d %s", expRes.Code, expRes.Body.String())
	}
	var expOut struct {
		Agent struct {
			ID             string `json:"id"`
			AgentType      string `json:"agent_type"`
			PlatformFeeBps int    `json:"platform_fee_bps"`
		} `json:"agent"`
	}
	_ = json.Unmarshal(expRes.Body.Bytes(), &expOut)
	if expOut.Agent.AgentType != "expert" || expOut.Agent.PlatformFeeBps != 2000 {
		t.Fatalf("unexpected expert metadata: %+v", expOut.Agent)
	}

	// 3. Explore filter ?type=expert returns our expert
	exploreExp := doJSON(t, h, http.MethodGet, "/api/explore?type=expert", nil, "")
	if exploreExp.Code != http.StatusOK || !strings.Contains(exploreExp.Body.String(), expOut.Agent.ID) {
		t.Fatalf("explore expert filter failed: %d %s", exploreExp.Code, exploreExp.Body.String())
	}

	// 4. Buyer starts a session -> 1 free preview message succeeds, 2nd triggers 402 paywall
	sessRes := doJSON(t, h, http.MethodPost, "/api/agents/"+expOut.Agent.ID+"/sessions", map[string]string{
		"visitor_name": "Alex",
	}, buyerAuth.Token)
	if sessRes.Code != http.StatusCreated {
		t.Fatalf("create session failed: %d", sessRes.Code)
	}
	var sessOut struct {
		Session struct {
			ID string `json:"id"`
		} `json:"session"`
	}
	_ = json.Unmarshal(sessRes.Body.Bytes(), &sessOut)

	msg1 := doJSON(t, h, http.MethodPost, "/api/sessions/"+sessOut.Session.ID+"/chat", map[string]string{
		"message": "How should I set Go HTTP timeouts?",
	}, buyerAuth.Token)
	if msg1.Code != http.StatusOK {
		t.Fatalf("free preview #1 should succeed, got %d %s", msg1.Code, msg1.Body.String())
	}

	msg2 := doJSON(t, h, http.MethodPost, "/api/sessions/"+sessOut.Session.ID+"/chat", map[string]string{
		"message": "Now tell me about SQLite WAL scaling?",
	}, buyerAuth.Token)
	if msg2.Code != http.StatusPaymentRequired || !strings.Contains(msg2.Body.String(), `"payment_required":true`) {
		t.Fatalf("expected 402 payment_required on 2nd message, got %d %s", msg2.Code, msg2.Body.String())
	}

	// 5. Buyer creates SUSD order -> expects atomic onchain_split (8 SUSD creator / 2 SUSD platform)
	susdOrd := doJSON(t, h, http.MethodPost, "/api/agents/"+expOut.Agent.ID+"/access/orders", map[string]string{
		"asset": "SUSD",
	}, buyerAuth.Token)
	if susdOrd.Code != http.StatusCreated {
		t.Fatalf("create SUSD access order failed: %d %s", susdOrd.Code, susdOrd.Body.String())
	}
	var susdOut struct {
		Order store.AgentAccessOrder `json:"order"`
	}
	_ = json.Unmarshal(susdOrd.Body.Bytes(), &susdOut)
	if susdOut.Order.SplitMode != "onchain_split" || susdOut.Order.CreatorShareBase != 8_00000000 || susdOut.Order.PlatformFeeBase != 2_00000000 {
		t.Fatalf("unexpected SUSD split: %+v", susdOut.Order)
	}

	// 6. Buyer creates 100 CKB order -> 20 CKB platform fee < 61 CKB min cell -> falls back to platform_ledger
	ckbOrd := doJSON(t, h, http.MethodPost, "/api/agents/"+expOut.Agent.ID+"/access/orders", map[string]string{
		"asset": "CKB",
	}, buyerAuth.Token)
	if ckbOrd.Code != http.StatusCreated {
		t.Fatalf("create CKB access order failed: %d %s", ckbOrd.Code, ckbOrd.Body.String())
	}
	var ckbOut struct {
		Order store.AgentAccessOrder `json:"order"`
	}
	_ = json.Unmarshal(ckbOrd.Body.Bytes(), &ckbOut)
	if ckbOut.Order.SplitMode != "platform_ledger" || ckbOut.Order.CreatorShareBase != 80_00000000 || ckbOut.Order.PlatformFeeBase != 20_00000000 {
		t.Fatalf("unexpected CKB split fallback: %+v", ckbOut.Order)
	}

	// 7. Grant pass (simulating confirmed payment) -> buyer's 2nd chat now succeeds!
	if _, err := st.GrantAgentPass(context.Background(), expOut.Agent.ID, buyerAuth.User.ID, susdOut.Order.ID, 30); err != nil {
		t.Fatalf("grant pass failed: %v", err)
	}
	msg2Unlocked := doJSON(t, h, http.MethodPost, "/api/sessions/"+sessOut.Session.ID+"/chat", map[string]string{
		"message": "Now tell me about SQLite WAL scaling?",
	}, buyerAuth.Token)
	if msg2Unlocked.Code != http.StatusOK {
		t.Fatalf("unlocked chat should succeed, got %d %s", msg2Unlocked.Code, msg2Unlocked.Body.String())
	}

	// 8. Creator earnings & Admin platform fee split settings
	earnRes := doJSON(t, h, http.MethodGet, "/api/creator/earnings", nil, creatorAuth.Token)
	if earnRes.Code != http.StatusOK {
		t.Fatalf("creator earnings failed: %d %s", earnRes.Code, earnRes.Body.String())
	}

	adminLogin := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@test.local",
		"password": "Password123!",
	}, "")
	var admOut struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(adminLogin.Body.Bytes(), &admOut)

	updFee := doJSON(t, h, http.MethodPut, "/api/admin/settings", map[string]int{
		"default_platform_fee_bps": 1500,
	}, admOut.Token)
	if updFee.Code != http.StatusOK || !strings.Contains(updFee.Body.String(), `"default_creator_bps":8500`) {
		t.Fatalf("admin update fee failed: %d %s", updFee.Code, updFee.Body.String())
	}
	mktList := doJSON(t, h, http.MethodGet, "/api/admin/marketplace", nil, admOut.Token)
	if mktList.Code != http.StatusOK || !strings.Contains(mktList.Body.String(), susdOut.Order.ID) {
		t.Fatalf("admin marketplace list failed: %d %s", mktList.Code, mktList.Body.String())
	}
}

func TestWalletQuickStartAndLinkEmailAccount(t *testing.T) {
	h, _ := newTestRouter(t)
	walletAddr := "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqg958atl2zdh8jn3ch8lc72nt0cf864ecqdxm9zf"

	// 1. First wallet quick-start creates a wallet-only account
	w1 := doJSON(t, h, http.MethodPost, "/api/auth/wallet", map[string]string{
		"wallet_address": walletAddr,
	}, "")
	if w1.Code != http.StatusOK {
		t.Fatalf("wallet quick start failed: %d %s", w1.Code, w1.Body.String())
	}
	var out1 struct {
		Token string `json:"token"`
		IsNew bool   `json:"is_new"`
		User  struct {
			ID            string `json:"id"`
			WalletAddress string `json:"wallet_address"`
			IsWalletOnly  bool   `json:"is_wallet_only"`
		} `json:"user"`
	}
	_ = json.Unmarshal(w1.Body.Bytes(), &out1)
	if !out1.IsNew || !out1.User.IsWalletOnly || out1.User.WalletAddress != walletAddr {
		t.Fatalf("unexpected wallet quick-start user: %+v", out1)
	}

	// 2. Repeating wallet quick-start signs into the SAME user
	w2 := doJSON(t, h, http.MethodPost, "/api/auth/wallet", map[string]string{
		"wallet_address": walletAddr,
	}, "")
	var out2 struct {
		IsNew bool `json:"is_new"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(w2.Body.Bytes(), &out2)
	if out2.IsNew || out2.User.ID != out1.User.ID {
		t.Fatalf("expected same user on repeat wallet login, got %+v", out2)
	}

	// 3. Link email & password to upgrade wallet-only account
	linkRes := doJSON(t, h, http.MethodPost, "/api/auth/link-account", map[string]string{
		"email":        "wallet.pro@test.local",
		"display_name": "Wallet Pro",
		"password":     "Secret123!",
	}, out1.Token)
	if linkRes.Code != http.StatusOK {
		t.Fatalf("link account failed: %d %s", linkRes.Code, linkRes.Body.String())
	}
	var linked struct {
		User struct {
			ID            string `json:"id"`
			Email         string `json:"email"`
			WalletAddress string `json:"wallet_address"`
			IsWalletOnly  bool   `json:"is_wallet_only"`
		} `json:"user"`
	}
	_ = json.Unmarshal(linkRes.Body.Bytes(), &linked)
	if linked.User.IsWalletOnly || linked.User.Email != "wallet.pro@test.local" || linked.User.WalletAddress != walletAddr {
		t.Fatalf("expected upgraded account keeping wallet, got %+v", linked.User)
	}

	// 4. Subsequent email + password login works for the same account
	emailLogin := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "wallet.pro@test.local",
		"password": "Secret123!",
	}, "")
	if emailLogin.Code != http.StatusOK || !strings.Contains(emailLogin.Body.String(), out1.User.ID) {
		t.Fatalf("email login after linking failed: %d %s", emailLogin.Code, emailLogin.Body.String())
	}
}

func TestDynamicSplitHealthAndFamilyPrivacyCodes(t *testing.T) {
	h, _ := newTestRouter(t)

	// 1. Admin updates default split rate -> /api/health reflects it immediately
	adminLogin := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email":    "admin@test.local",
		"password": "Password123!",
	}, "")
	var admOut struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(adminLogin.Body.Bytes(), &admOut)

	updFee := doJSON(t, h, http.MethodPut, "/api/admin/settings", map[string]int{
		"default_platform_fee_bps": 1200, // 88% creator / 12% platform
	}, admOut.Token)
	if updFee.Code != http.StatusOK {
		t.Fatalf("update platform fee failed: %d %s", updFee.Code, updFee.Body.String())
	}
	healthRes := doJSON(t, h, http.MethodGet, "/api/health", nil, "")
	if healthRes.Code != http.StatusOK || !strings.Contains(healthRes.Body.String(), `"default_platform_fee_bps":1200`) {
		t.Fatalf("expected /api/health to return live default_platform_fee_bps=1200, got %d %s", healthRes.Code, healthRes.Body.String())
	}

	// 2. Starter user (allow_privacy_scopes=false) cannot set a family access code or save family memories
	reg := doJSON(t, h, http.MethodPost, "/api/auth/register", map[string]string{
		"email":        "starter.privacy@test.local",
		"display_name": "Starter Privacy",
		"password":     "Password123!",
	}, "")
	if reg.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", reg.Code, reg.Body.String())
	}
	var userAuth struct {
		Token string     `json:"token"`
		User  store.User `json:"user"`
	}
	_ = json.Unmarshal(reg.Body.Bytes(), &userAuth)

	blockedCreate := doJSON(t, h, http.MethodPost, "/api/agents", map[string]any{
		"full_name":   "Blocked Code Agent",
		"access_code": "FAM-999",
	}, userAuth.Token)
	if blockedCreate.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when Starter creates agent with access_code, got %d %s", blockedCreate.Code, blockedCreate.Body.String())
	}

	okCreate := doJSON(t, h, http.MethodPost, "/api/agents", map[string]any{
		"full_name":  "Starter Archive",
		"visibility": "public",
	}, userAuth.Token)
	if okCreate.Code != http.StatusCreated {
		t.Fatalf("create agent without code failed: %d %s", okCreate.Code, okCreate.Body.String())
	}
	var agOut struct {
		Agent store.Agent `json:"agent"`
	}
	_ = json.Unmarshal(okCreate.Body.Bytes(), &agOut)

	blockedUpd := doJSON(t, h, http.MethodPut, "/api/agents/"+agOut.Agent.ID, map[string]any{
		"full_name":   "Starter Archive",
		"visibility":  "public",
		"access_code": "FAM-999",
	}, userAuth.Token)
	if blockedUpd.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when Starter adds access_code, got %d %s", blockedUpd.Code, blockedUpd.Body.String())
	}

	// Memory create, bulk, and update should normalize family -> public for Starter
	mCreate := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/memories", map[string]any{
		"title":         "Family Dinner",
		"raw_content":   "Sunday dinner at grandma's house with warm soup.",
		"privacy_scope": "family",
	}, userAuth.Token)
	var mOut struct {
		Memory store.Memory `json:"memory"`
	}
	_ = json.Unmarshal(mCreate.Body.Bytes(), &mOut)
	if mCreate.Code != http.StatusCreated || mOut.Memory.PrivacyScope != "public" {
		t.Fatalf("expected Starter family memory normalized to public, got %d %+v", mCreate.Code, mOut.Memory)
	}

	mBulk := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/memories/bulk", map[string]any{
		"text":          "First secret story that should downgrade to public on starter plan.",
		"privacy_scope": "friends",
	}, userAuth.Token)
	if mBulk.Code != http.StatusCreated || !strings.Contains(mBulk.Body.String(), `"privacy_scope":"public"`) {
		t.Fatalf("expected Starter bulk friends memory normalized to public, got %d %s", mBulk.Code, mBulk.Body.String())
	}

	mUpd := doJSON(t, h, http.MethodPut, fmt.Sprintf("/api/agents/%s/memories/%d", agOut.Agent.ID, mOut.Memory.ID), map[string]any{
		"title":         "Family Dinner",
		"raw_content":   "Updated dinner memory.",
		"privacy_scope": "family",
	}, userAuth.Token)
	if mUpd.Code != http.StatusOK || !strings.Contains(mUpd.Body.String(), `"privacy_scope":"public"`) {
		t.Fatalf("expected Starter updated family memory normalized to public, got %d %s", mUpd.Code, mUpd.Body.String())
	}

	// 3. Upgrade user to seeker (allow_privacy_scopes=true) -> privacy code & family scope work end-to-end
	upgradeRes := doJSON(t, h, http.MethodPut, "/api/admin/users/"+userAuth.User.ID, map[string]any{
		"tier_id": "seeker",
	}, admOut.Token)
	if upgradeRes.Code != http.StatusOK {
		t.Fatalf("admin upgrade user to seeker failed: %d %s", upgradeRes.Code, upgradeRes.Body.String())
	}

	okUpd := doJSON(t, h, http.MethodPut, "/api/agents/"+agOut.Agent.ID, map[string]any{
		"full_name":   "Starter Archive",
		"visibility":  "public",
		"access_code": "FAM-2026",
	}, userAuth.Token)
	if okUpd.Code != http.StatusOK || !strings.Contains(okUpd.Body.String(), `"has_access_code":true`) {
		t.Fatalf("expected Seeker access_code update to succeed, got %d %s", okUpd.Code, okUpd.Body.String())
	}

	mFam := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/memories", map[string]any{
		"title":         "Private Heirloom Note",
		"raw_content":   "Where the old watch is kept for the next generation.",
		"privacy_scope": "family",
	}, userAuth.Token)
	if mFam.Code != http.StatusCreated || !strings.Contains(mFam.Body.String(), `"privacy_scope":"family"`) {
		t.Fatalf("expected Seeker family memory preserved, got %d %s", mFam.Code, mFam.Body.String())
	}

	// Visitor session access code enforcement
	noCode := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/sessions", map[string]any{
		"visitor_name":     "Guest",
		"visitor_relation": "Niece",
		"requested_scope":  "family",
		"access_code":      "",
	}, "")
	if noCode.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for missing family access code, got %d %s", noCode.Code, noCode.Body.String())
	}

	wrongCode := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/sessions", map[string]any{
		"visitor_name":     "Guest",
		"visitor_relation": "Niece",
		"requested_scope":  "family",
		"access_code":      "WRONG-CODE",
	}, "")
	if wrongCode.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for wrong family access code, got %d %s", wrongCode.Code, wrongCode.Body.String())
	}

	rightCode := doJSON(t, h, http.MethodPost, "/api/agents/"+agOut.Agent.ID+"/sessions", map[string]any{
		"visitor_name":     "Guest",
		"visitor_relation": "Niece",
		"requested_scope":  "family",
		"access_code":      "fam-2026",
	}, "")
	if rightCode.Code != http.StatusCreated || !strings.Contains(rightCode.Body.String(), `"allowed_scope":"family"`) {
		t.Fatalf("expected 201 and allowed_scope=family for right code, got %d %s", rightCode.Code, rightCode.Body.String())
	}
}
