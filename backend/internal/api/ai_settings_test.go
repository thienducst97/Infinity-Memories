package api_test

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestAdminAIModelSettings(t *testing.T) {
	h, st := newTestRouter(t)
	login := doJSON(t, h, http.MethodPost, "/api/auth/login", map[string]string{
		"email": "admin@test.local", "password": "Password123!",
	}, "")
	var out struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(login.Body.Bytes(), &out)
	if out.Token == "" {
		t.Fatalf("admin login failed: %s", login.Body.String())
	}

	type payload struct {
		Settings map[string]string `json:"settings"`
		Catalog  struct {
			ClaudeModels []struct{ ID string } `json:"claude_models"`
		} `json:"catalog"`
	}
	get := doJSON(t, h, http.MethodGet, "/api/admin/ai", nil, out.Token)
	var p payload
	if get.Code != http.StatusOK || json.Unmarshal(get.Body.Bytes(), &p) != nil || len(p.Catalog.ClaudeModels) == 0 {
		t.Fatalf("get ai settings: %d %s", get.Code, get.Body.String())
	}

	// Switch models and effort; the change is live and persisted.
	upd := doJSON(t, h, http.MethodPut, "/api/admin/ai", map[string]string{
		"default_model": "claude-sonnet-5-5", "fast_model": "claude-haiku-5-5", "chat_effort": "high",
	}, out.Token)
	if upd.Code != http.StatusOK || json.Unmarshal(upd.Body.Bytes(), &p) != nil {
		t.Fatalf("update: %d %s", upd.Code, upd.Body.String())
	}
	if p.Settings["default_model"] != "claude-sonnet-5-5" || p.Settings["chat_effort"] != "high" {
		t.Fatalf("settings not applied: %+v", p.Settings)
	}
	if v := st.GetPlatformSetting(t.Context(), "ai_default_model", ""); v != "claude-sonnet-5-5" {
		t.Fatalf("not persisted: %q", v)
	}

	// Invalid values are rejected and change nothing.
	for _, bad := range []map[string]string{
		{"chat_effort": "turbo"},
		{"default_model": "Not A Model!"},
		{"default_model": "claude-sonnet-9-9"}, // unverifiable without a key
	} {
		if r := doJSON(t, h, http.MethodPut, "/api/admin/ai", bad, out.Token); r.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for %v, got %d", bad, r.Code)
		}
	}

	// Non-admins cannot read or change AI settings.
	reg := doJSON(t, h, http.MethodPost, "/api/auth/register", map[string]string{
		"email": "u@test.local", "password": "Password123!", "display_name": "U",
	}, "")
	var ru struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(reg.Body.Bytes(), &ru)
	if r := doJSON(t, h, http.MethodPut, "/api/admin/ai", map[string]string{"chat_effort": "low"}, ru.Token); r.Code != http.StatusForbidden {
		t.Fatalf("non-admin should get 403, got %d", r.Code)
	}

	// A plan may follow the platform default (empty model).
	tier := doJSON(t, h, http.MethodGet, "/api/admin/tiers", nil, out.Token)
	var tiers struct {
		Tiers []map[string]any `json:"tiers"`
	}
	_ = json.Unmarshal(tier.Body.Bytes(), &tiers)
	tr := tiers.Tiers[0]
	tr["claude_model"] = ""
	if r := doJSON(t, h, http.MethodPut, "/api/admin/tiers/"+tr["id"].(string), tr, out.Token); r.Code != http.StatusOK {
		t.Fatalf("tier save with platform default: %d %s", r.Code, r.Body.String())
	}
	tr["claude_model"] = "bad model"
	if r := doJSON(t, h, http.MethodPut, "/api/admin/tiers/"+tr["id"].(string), tr, out.Token); r.Code != http.StatusBadRequest {
		t.Fatalf("tier with invalid model should be 400, got %d", r.Code)
	}
}
