package memory

import (
	"context"
	"testing"

	"infinity_memories/backend/internal/store"
)

// fakeEmbedder returns a fixed vector so tests can tell which model produced it.
type fakeEmbedder struct {
	model string
	vec   []float32
	calls int
}

func (f *fakeEmbedder) Enabled() bool { return true }
func (f *fakeEmbedder) Model() string { return f.model }
func (f *fakeEmbedder) Embed(_ context.Context, texts []string, _ string) ([][]float32, error) {
	f.calls++
	out := make([][]float32, len(texts))
	for i := range texts {
		out[i] = append([]float32(nil), f.vec...)
	}
	return out, nil
}

// Changing the embedding model must never alter memory text, must not compare
// vectors across models, and must re-embed old memories in the background.
func TestEmbeddingModelSwitchKeepsMemories(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	u, _ := st.CreateUser(ctx, "e@example.com", "E", "hash")
	a, err := st.CreateAgent(ctx, &store.Agent{UserID: u.ID, FullName: "Bà Tư"})
	if err != nil {
		t.Fatal(err)
	}

	old := &fakeEmbedder{model: "voyage-multilingual-2", vec: []float32{1, 0, 0}}
	eng := NewEngine(st, nil, old)
	raw := "Mùa mưa năm 1975 bà gánh rau ra chợ Bến Thành."
	saved, err := eng.DistillAndEmbed(ctx, u.ID, &store.Memory{AgentID: a.ID, RawContent: raw, Importance: 5, PrivacyScope: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if saved.EmbeddingModel != "voyage-multilingual-2" {
		t.Fatalf("expected old model tag, got %q", saved.EmbeddingModel)
	}

	// Switch to a new model with the SAME dimension but a different vector space.
	newEmb := &fakeEmbedder{model: "voyage-4", vec: []float32{0, 1, 0}}
	eng2 := NewEngine(st, nil, newEmb)

	if !sameEmbeddingSpace("voyage-4", "voyage-4-large") || sameEmbeddingSpace("voyage-4", "voyage-multilingual-2") {
		t.Fatal("sameEmbeddingSpace family rules wrong")
	}

	// Recall still finds the memory (lexical path) before reindexing.
	res, err := eng2.Recall(ctx, a.ID, "chợ Bến Thành", "public", 5)
	if err != nil || len(res) == 0 {
		t.Fatalf("memory not recallable after model switch: %v %+v", err, res)
	}

	n, err := eng2.ReindexStaleEmbeddings(ctx)
	if err != nil || n != 1 {
		t.Fatalf("reindex: n=%d err=%v", n, err)
	}
	again, _ := eng2.ReindexStaleEmbeddings(ctx)
	if again != 0 {
		t.Fatalf("reindex should be idempotent, re-embedded %d", again)
	}

	mems, err := st.ListMemories(ctx, a.ID, nil)
	if err != nil || len(mems) != 1 {
		t.Fatalf("memories lost: %v %d", err, len(mems))
	}
	m := mems[0]
	if m.RawContent != raw {
		t.Fatalf("memory text changed: %q", m.RawContent)
	}
	if m.EmbeddingModel != "voyage-4" || len(m.Embedding) != 3 || m.Embedding[1] != 1 {
		t.Fatalf("embedding not refreshed: model=%q vec=%v", m.EmbeddingModel, m.Embedding)
	}
}
