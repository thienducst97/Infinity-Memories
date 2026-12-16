package memory

import (
	"context"
	"strings"
	"testing"

	"infinity_memories/backend/internal/store"
)

func TestHybridRecallAndPrivacyScopes(t *testing.T) {
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctx := context.Background()
	u, err := st.CreateUser(ctx, "test@example.com", "Tester", "hash")
	if err != nil {
		t.Fatal(err)
	}
	a, err := st.CreateAgent(ctx, &store.Agent{
		UserID:   u.ID,
		FullName: "Nguyễn Văn A",
		Bio:      "Kỹ sư phần mềm yêu thích du lịch.",
	})
	if err != nil {
		t.Fatal(err)
	}

	_, err = st.CreateMemory(ctx, &store.Memory{
		AgentID:      a.ID,
		Category:     "career",
		Timeframe:    "2018",
		Title:        "Dự án khởi nghiệp đầu tiên ở Hà Nội",
		Summary:      "Năm 2018 tôi xây dựng sản phẩm đầu tiên cùng nhóm bạn.",
		RawContent:   "Năm 2018 ở Hà Nội, tôi viết dòng code Go đầu tiên cho dự án khởi nghiệp.",
		Importance:   9,
		PrivacyScope: "public",
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = st.CreateMemory(ctx, &store.Memory{
		AgentID:      a.ID,
		Category:     "family",
		Timeframe:    "2022",
		Title:        "Bí mật gia đình về căn nhà Đà Lạt",
		Summary:      "Chìa khóa dự phòng gửi ở nhà cô Lan.",
		RawContent:   "Chìa khóa căn nhà Đà Lạt và sổ tiết kiệm gia đình cất trong tủ gỗ.",
		Importance:   10,
		PrivacyScope: "family",
	})
	if err != nil {
		t.Fatal(err)
	}

	eng := NewEngine(st, nil, nil)

	// Public visitor must NOT see family memory
	pubRes, err := eng.Recall(ctx, a.ID, "Đà Lạt gia đình chìa khóa", "public", 5)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range pubRes {
		if r.Memory.PrivacyScope != "public" {
			t.Fatalf("privacy leak: public visitor recalled scope=%s", r.Memory.PrivacyScope)
		}
	}

	// Family visitor MUST recall family memory first
	famRes, err := eng.Recall(ctx, a.ID, "Đà Lạt chìa khóa", "family", 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(famRes) == 0 || !strings.Contains(famRes[0].Memory.Title, "Đà Lạt") {
		t.Fatalf("expected family memory first, got %+v", famRes)
	}

	// Verify System Prompt uses Claude Prompt Caching ephemeral block
	blocks := eng.BuildSystemBlocks(a, nil, &store.Session{VisitorName: "Con gái", VisitorRelation: "family", AllowedScope: "family"}, famRes)
	if len(blocks) != 2 || blocks[0].CacheControl == nil || blocks[0].CacheControl.Type != "ephemeral" {
		t.Fatalf("expected cached static system block + dynamic block, got %+v", blocks)
	}
}
