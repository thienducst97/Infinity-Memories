package claude

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestThinkingBlocksEchoUnchanged(t *testing.T) {
	var resp Response
	body := `{"id":"m","content":[
		{"type":"thinking","thinking":"","signature":"sig123"},
		{"type":"redacted_thinking","data":"abc"},
		{"type":"text","text":"Để tôi nhớ lại..."},
		{"type":"tool_use","id":"tu1","name":"recall_deep_memory","input":{"query":"x"}}
	],"stop_reason":"tool_use"}`
	if err := json.Unmarshal([]byte(body), &resp); err != nil {
		t.Fatal(err)
	}
	out, err := json.Marshal(resp.EchoContent())
	if err != nil {
		t.Fatal(err)
	}
	s := string(out)
	for _, want := range []string{`"thinking":""`, `"signature":"sig123"`, `"data":"abc"`, `"id":"tu1"`} {
		if !strings.Contains(s, want) {
			t.Fatalf("echo missing %s: %s", want, s)
		}
	}
	if len(resp.ToolUses()) != 1 {
		t.Fatal("expected one tool use")
	}
}

func TestFallbackBoundary(t *testing.T) {
	var resp Response
	body := `{"content":[
		{"type":"thinking","thinking":"","signature":"s1"},
		{"type":"tool_use","id":"old","name":"t","input":{}},
		{"type":"fallback","model":"claude-opus-5"},
		{"type":"tool_use","id":"new","name":"t","input":{}}
	]}`
	if err := json.Unmarshal([]byte(body), &resp); err != nil {
		t.Fatal(err)
	}
	echo := resp.EchoContent()
	if len(echo) != 2 || echo[0].Type != "fallback" || echo[1].ID != "new" {
		t.Fatalf("unexpected echo: %+v", echo)
	}
	raw, _ := json.Marshal(echo[0])
	if !strings.Contains(string(raw), `"model":"claude-opus-5"`) {
		t.Fatalf("fallback block not echoed verbatim: %s", raw)
	}
	if tu := resp.ToolUses(); len(tu) != 1 || tu[0].ID != "new" {
		t.Fatalf("only post-fallback tool uses should run: %+v", tu)
	}
}

func TestPrepareModelAware(t *testing.T) {
	c := New("k", "claude-opus-5-5", "claude-haiku-5-5")

	r := Request{Effort: "medium"}
	betas := c.prepare(&r, 100)
	if r.Model != "claude-opus-5-5" || r.OutputConfig == nil || r.OutputConfig.Effort != "medium" || r.Fallbacks != "default" || len(betas) != 1 {
		t.Fatalf("opus 5.5 request wrong: %+v betas=%v", r, betas)
	}

	h := Request{Model: "claude-haiku-5-5", Effort: "low"}
	if b := c.prepare(&h, 100); h.Fallbacks != nil || len(b) != 0 || h.OutputConfig == nil {
		t.Fatalf("haiku 5.5 must not send fallbacks: %+v", h)
	}

	legacy := Request{Model: "claude-haiku-4-5", Effort: "low"}
	c.prepare(&legacy, 100)
	if legacy.OutputConfig != nil || legacy.Fallbacks != nil {
		t.Fatalf("legacy model must not get effort/fallbacks: %+v", legacy)
	}
	js, _ := json.Marshal(legacy)
	if strings.Contains(string(js), "Effort") || strings.Contains(string(js), "temperature") {
		t.Fatalf("unexpected fields: %s", js)
	}
}
