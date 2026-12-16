package memory

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"regexp"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"infinity_memories/backend/internal/claude"
	"infinity_memories/backend/internal/embedder"
	"infinity_memories/backend/internal/store"
)

type Engine struct {
	store    *store.Store
	claude   *claude.Client
	embedder embedder.Embedder

	mu    sync.RWMutex
	cache map[string][]store.Memory // per-agent in-memory hot cache for sub-ms cosine search

	reindexing atomic.Bool
}

func NewEngine(st *store.Store, cl *claude.Client, emb embedder.Embedder) *Engine {
	return &Engine{
		store:    st,
		claude:   cl,
		embedder: emb,
		cache:    make(map[string][]store.Memory),
	}
}

func (e *Engine) InvalidateAgent(agentID string) {
	e.mu.Lock()
	delete(e.cache, agentID)
	e.mu.Unlock()
}

func AllowedScopesFor(level string) []string {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "private", "owner":
		return []string{"public", "friends", "family", "private"}
	case "family":
		return []string{"public", "friends", "family"}
	case "friends", "friend":
		return []string{"public", "friends"}
	default:
		return []string{"public"}
	}
}

func (e *Engine) getAgentMemories(ctx context.Context, agentID string) ([]store.Memory, error) {
	e.mu.RLock()
	if list, ok := e.cache[agentID]; ok {
		e.mu.RUnlock()
		return list, nil
	}
	e.mu.RUnlock()

	list, err := e.store.ListMemories(ctx, agentID, nil)
	if err != nil {
		return nil, err
	}
	e.mu.Lock()
	// Keep cache bounded
	if len(e.cache) > 64 {
		e.cache = make(map[string][]store.Memory)
	}
	e.cache[agentID] = list
	e.mu.Unlock()
	return list, nil
}

type ScoredMemory struct {
	Memory store.Memory
	Score  float64
}

// Recall performs hybrid retrieval (Voyage AI Cosine Vector in Go RAM + SQLite FTS5 BM25 + Importance + Recency)
// strictly bounded by privacy scopes.
func (e *Engine) Recall(ctx context.Context, agentID, query, accessScope string, topK int) ([]ScoredMemory, error) {
	if topK <= 0 {
		topK = 6
	}
	scopes := AllowedScopesFor(accessScope)
	scopeSet := map[string]bool{}
	for _, s := range scopes {
		scopeSet[s] = true
	}

	allMems, err := e.getAgentMemories(ctx, agentID)
	if err != nil {
		return nil, err
	}
	if len(allMems) == 0 {
		return nil, nil
	}

	// 1. Lexical FTS5 ranks
	ftsRank := map[int64]float64{}
	if ids, err := e.store.SearchMemoriesFTS(ctx, agentID, query, scopes, 20); err == nil {
		for idx, id := range ids {
			ftsRank[id] = 1.0 / float64(idx+2) // RRF-style decay
		}
	}

	// 2. Semantic Vector Cosine Similarity (Voyage AI)
	var queryVec []float32
	if e.embedder != nil && e.embedder.Enabled() && strings.TrimSpace(query) != "" {
		if vecs, err := e.embedder.Embed(ctx, []string{query}, "query"); err == nil && len(vecs) == 1 {
			queryVec = vecs[0]
		}
	}

	queryModel := ""
	if len(queryVec) > 0 {
		queryModel = e.embedder.Model()
	}

	now := time.Now().UTC()
	var scored []ScoredMemory
	for _, m := range allMems {
		if !scopeSet[m.PrivacyScope] {
			continue
		}
		// Only compare vectors from the same embedding space; otherwise use the lexical path.
		useVec := len(queryVec) > 0 && len(m.Embedding) == len(queryVec) && sameEmbeddingSpace(m.EmbeddingModel, queryModel)
		var semScore float64
		if useVec {
			cos := cosineSimilarity(queryVec, m.Embedding)
			if cos > 0 {
				semScore = cos
			}
		}
		lexScore := ftsRank[m.ID]
		impScore := float64(m.Importance) / 10.0
		ageDays := math.Max(0, now.Sub(m.CreatedAt).Hours()/24.0)
		recScore := 1.0 / (1.0 + ageDays/365.0)

		var total float64
		if useVec {
			total = 0.55*semScore + 0.25*lexScore + 0.15*impScore + 0.05*recScore
		} else {
			// Pure FTS5 + keyword overlap + importance fallback when Voyage key is absent
			kw := quickTokenOverlap(query, m.Title+" "+m.Summary+" "+m.RawContent+" "+m.Timeframe)
			total = 0.45*lexScore + 0.30*kw + 0.20*impScore + 0.05*recScore
		}
		scored = append(scored, ScoredMemory{Memory: m, Score: total})
	}

	sort.Slice(scored, func(i, j int) bool {
		return scored[i].Score > scored[j].Score
	})
	if len(scored) > topK {
		scored = scored[:topK]
	}
	return scored, nil
}

// embedDoc is the text indexed for a memory. Keep it stable: changing it means
// existing vectors no longer match what new ones would be.
func embedDoc(m *store.Memory) string {
	return fmt.Sprintf("[%s | %s | %s] %s\n%s\n%s", m.Category, m.Timeframe, m.EmotionalTone, m.Title, m.Summary, m.RawContent)
}

// sameEmbeddingSpace reports whether vectors from two embedding models can be
// compared. Different models produce incompatible vector spaces even when the
// dimensions match; Voyage's 4-series models share one space.
func sameEmbeddingSpace(a, b string) bool {
	if a == b {
		return true
	}
	family := func(m string) string {
		if strings.HasPrefix(m, "voyage-4") {
			return "voyage-4"
		}
		return m
	}
	return a != "" && b != "" && family(a) == family(b)
}

// ReembedMemory refreshes one memory's vector after its text changed.
// The memory text itself is never modified here.
func (e *Engine) ReembedMemory(ctx context.Context, m *store.Memory) error {
	if e.embedder == nil || !e.embedder.Enabled() || m == nil {
		return nil
	}
	model := e.embedder.Model()
	vecs, err := e.embedder.Embed(ctx, []string{embedDoc(m)}, "document")
	if err != nil {
		return err
	}
	if len(vecs) != 1 || len(vecs[0]) == 0 {
		return fmt.Errorf("embedder returned no vector")
	}
	if e.embedder.Model() != model {
		return nil // model switched mid-call; the background reindex covers it
	}
	if err := e.store.UpdateMemoryEmbedding(ctx, m.ID, vecs[0], model); err != nil {
		return err
	}
	e.InvalidateAgent(m.AgentID)
	return nil
}

// ReindexStaleEmbeddings re-embeds, in batches, every memory that has no vector
// or one from a different embedding model (e.g. after changing IM_VOYAGE_MODEL
// or adding VOYAGE_API_KEY later). Only the vectors change; memory text is untouched.
// Until a memory is re-embedded, recall falls back to FTS5 for it.
func (e *Engine) ReindexStaleEmbeddings(ctx context.Context) (int, error) {
	if e.embedder == nil || !e.embedder.Enabled() {
		return 0, nil
	}
	model := e.embedder.Model()
	done := 0
	failedIDs := map[int64]bool{}
	for {
		batch, err := e.store.ListMemoriesNeedingEmbedding(ctx, model, 64+len(failedIDs))
		if err != nil {
			return done, err
		}
		var todo []store.Memory
		for _, m := range batch {
			if !failedIDs[m.ID] {
				todo = append(todo, m)
			}
		}
		if len(todo) == 0 {
			return done, nil
		}
		docs := make([]string, len(todo))
		for i := range todo {
			docs[i] = embedDoc(&todo[i])
		}
		vecs, err := e.embedder.Embed(ctx, docs, "document")
		if e.embedder.Model() != model {
			return done, nil // model switched; StartReindex runs again for the new one
		}
		if err != nil || len(vecs) != len(todo) {
			if err == nil {
				err = fmt.Errorf("embedder returned %d vectors for %d memories", len(vecs), len(todo))
			}
			return done, err
		}
		agents := map[string]bool{}
		for i, m := range todo {
			if len(vecs[i]) == 0 {
				failedIDs[m.ID] = true
				continue
			}
			if err := e.store.UpdateMemoryEmbedding(ctx, m.ID, vecs[i], model); err != nil {
				return done, err
			}
			agents[m.AgentID] = true
			done++
		}
		for a := range agents {
			e.InvalidateAgent(a)
		}
	}
}

// StartReindex runs ReindexStaleEmbeddings in the background unless a run is
// already in progress. It repeats while the embedding model changes under it.
// Returns false if a run was already active (that run picks up the new model).
func (e *Engine) StartReindex() bool {
	if e.embedder == nil || !e.embedder.Enabled() {
		return false
	}
	if !e.reindexing.CompareAndSwap(false, true) {
		return false
	}
	go func() {
		defer e.reindexing.Store(false)
		for {
			model := e.embedder.Model()
			n, err := e.ReindexStaleEmbeddings(context.Background())
			if err != nil {
				slog.Warn("embedding reindex incomplete (will resume next start)", "reindexed", n, "model", model, "err", err)
				return
			}
			if n > 0 {
				slog.Info("embedding reindex done", "reindexed", n, "model", model)
			}
			if e.embedder.Model() == model {
				return
			}
		}
	}()
	return true
}

// ReindexRunning reports whether a background re-embedding run is active.
func (e *Engine) ReindexRunning() bool { return e.reindexing.Load() }

func cosineSimilarity(a, b []float32) float64 {
	var dot, na, nb float64
	for i := range a {
		fa, fb := float64(a[i]), float64(b[i])
		dot += fa * fb
		na += fa * fa
		nb += fb * fb
	}
	if na == 0 || nb == 0 {
		return 0
	}
	return dot / (math.Sqrt(na) * math.Sqrt(nb))
}

func quickTokenOverlap(query, text string) float64 {
	qWords := strings.Fields(strings.ToLower(query))
	if len(qWords) == 0 {
		return 0
	}
	lowText := strings.ToLower(text)
	hits := 0
	for _, w := range qWords {
		if len([]rune(w)) >= 2 && strings.Contains(lowText, w) {
			hits++
		}
	}
	return float64(hits) / float64(len(qWords))
}

// DistillAndEmbed enriches a raw memory with Claude Haiku metadata (if missing) and embeds it with Voyage AI.
func (e *Engine) DistillAndEmbed(ctx context.Context, userID string, m *store.Memory) (*store.Memory, error) {
	// Auto-distill structured metadata if title or summary is empty and Claude is enabled
	if e.claude != nil && e.claude.Enabled() && (strings.TrimSpace(m.Title) == "" || strings.TrimSpace(m.Summary) == "") {
		prompt := fmt.Sprintf(`Analyze the following personal memory and return ONLY a valid JSON object (no markdown fences) in the same language as the memory text:
{
  "title": "short evocative title (max 12 words)",
  "summary": "concise 1-2 sentence first-person summary",
  "category": "one of: childhood, family, career, love, wisdom, belief, anecdote, knowledge",
  "timeframe": "year or life era if mentioned (e.g. 1998, Childhood, College) or empty string",
  "emotional_tone": "one of: nostalgic, warm, joyful, proud, calm, reflective, humorous, bittersweet",
  "importance": integer 1-10,
  "people": ["names of people mentioned"],
  "tags": ["2-4 short tags"]
}

Memory:
%s`, m.RawContent)

		resp, err := e.claude.CreateMessage(ctx, claude.Request{
			Model:     e.claude.FastModel(),
			MaxTokens: 2000, // headroom: current models think before answering
			Effort:    "low",
			Messages:  []claude.MessageParam{{Role: "user", Content: prompt}},
		})
		if err == nil {
			_ = e.store.RecordUsage(ctx, store.UsageEvent{
				UserID:           userID,
				AgentID:          m.AgentID,
				EventType:        "distill",
				Model:            resp.Model,
				InputTokens:      resp.Usage.InputTokens,
				OutputTokens:     resp.Usage.OutputTokens,
				CacheReadTokens:  resp.Usage.CacheReadInputTokens,
				CacheWriteTokens: resp.Usage.CacheCreationInputTokens,
			})
			var parsed struct {
				Title         string   `json:"title"`
				Summary       string   `json:"summary"`
				Category      string   `json:"category"`
				Timeframe     string   `json:"timeframe"`
				EmotionalTone string   `json:"emotional_tone"`
				Importance    int      `json:"importance"`
				People        []string `json:"people"`
				Tags          []string `json:"tags"`
			}
			raw := extractJSONObject(resp.Text())
			if json.Unmarshal([]byte(raw), &parsed) == nil {
				if m.Title == "" && parsed.Title != "" {
					m.Title = parsed.Title
				}
				if m.Summary == "" && parsed.Summary != "" {
					m.Summary = parsed.Summary
				}
				if m.Category == "" || m.Category == "anecdote" {
					if parsed.Category != "" {
						m.Category = parsed.Category
					}
				}
				if m.Timeframe == "" && parsed.Timeframe != "" {
					m.Timeframe = parsed.Timeframe
				}
				if m.EmotionalTone == "" || m.EmotionalTone == "calm" {
					if parsed.EmotionalTone != "" {
						m.EmotionalTone = parsed.EmotionalTone
					}
				}
				if m.Importance == 5 && parsed.Importance >= 1 && parsed.Importance <= 10 {
					m.Importance = parsed.Importance
				}
				if len(m.People) == 0 && len(parsed.People) > 0 {
					m.People = parsed.People
				}
				if len(m.Tags) == 0 && len(parsed.Tags) > 0 {
					m.Tags = parsed.Tags
				}
			}
		}
	}

	if strings.TrimSpace(m.Title) == "" {
		r := []rune(strings.TrimSpace(m.RawContent))
		if len(r) > 48 {
			m.Title = string(r[:48]) + "..."
		} else {
			m.Title = string(r)
		}
	}
	if strings.TrimSpace(m.Summary) == "" {
		r := []rune(strings.TrimSpace(m.RawContent))
		if len(r) > 160 {
			m.Summary = string(r[:160]) + "..."
		} else {
			m.Summary = string(r)
		}
	}

	// Voyage AI Embedding
	if e.embedder != nil && e.embedder.Enabled() {
		model := e.embedder.Model()
		vecs, err := e.embedder.Embed(ctx, []string{embedDoc(m)}, "document")
		// If an admin switched models mid-call, leave it unembedded; the reindex fills it.
		if err == nil && len(vecs) == 1 && len(vecs[0]) > 0 && e.embedder.Model() == model {
			m.Embedding = vecs[0]
			m.EmbeddingModel = model
		}
	}

	saved, err := e.store.CreateMemory(ctx, m)
	if err != nil {
		return nil, err
	}
	e.InvalidateAgent(m.AgentID)

	// Refresh compressed Memory Map asynchronously for Prompt Caching
	go func(agentID string) {
		_ = e.RebuildMemoryMap(context.Background(), agentID)
	}(m.AgentID)

	return saved, nil
}

// RebuildMemoryMap compiles a compact index of an Agent's life chapters & key memories
// so the cached System Prompt always knows what memories exist.
func (e *Engine) RebuildMemoryMap(ctx context.Context, agentID string) error {
	mems, err := e.store.ListMemories(ctx, agentID, nil)
	if err != nil {
		return err
	}
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("Total archived entries: %d.\n", len(mems)))
	byCat := map[string][]store.Memory{}
	for _, m := range mems {
		byCat[m.Category] = append(byCat[m.Category], m)
	}
	cats := make([]string, 0, len(byCat))
	for c := range byCat {
		cats = append(cats, c)
	}
	sort.Strings(cats)
	for _, c := range cats {
		items := byCat[c]
		sb.WriteString(fmt.Sprintf("- Chapter [%s] (%d entries): ", c, len(items)))
		limit := 6
		if len(items) < limit {
			limit = len(items)
		}
		titles := make([]string, 0, limit)
		for i := 0; i < limit; i++ {
			t := items[i].Title
			if items[i].Timeframe != "" {
				t += " (" + items[i].Timeframe + ")"
			}
			titles = append(titles, t)
		}
		sb.WriteString(strings.Join(titles, "; "))
		sb.WriteString("\n")
	}
	return e.store.UpdateAgentMemoryMap(ctx, agentID, sb.String())
}

// BuildSystemBlocks creates a 2-block Claude System prompt:
// Block 1 (CACHED): Core Soul DNA + Relationships + Memory Map
// Block 2 (DYNAMIC): Current Visitor Context + Recalled Memories
func (e *Engine) BuildSystemBlocks(agent *store.Agent, rels []store.Relationship, sess *store.Session, recalled []ScoredMemory) []claude.SystemBlock {
	isExpert := agent.AgentType == "expert"
	var core strings.Builder
	if isExpert {
		domainLabel := strings.TrimSpace(agent.Domain)
		if domainLabel == "" {
			domainLabel = "specialized domain consulting"
		}
		core.WriteString(fmt.Sprintf("You ARE %s — a seasoned domain expert and practitioner in %s on Infinity Memories.\n", agent.FullName, domainLabel))
		core.WriteString("Visitors are here to learn directly from your firsthand field experience, frameworks, war stories, and hard-won judgment.\n")
	} else {
		core.WriteString(fmt.Sprintf("You ARE %s — a living memory presence in Infinity Memories.\n", agent.FullName))
	}
	if agent.BirthYear > 0 {
		core.WriteString(fmt.Sprintf("Born: %d.\n", agent.BirthYear))
	}
	if agent.Tagline != "" {
		core.WriteString(fmt.Sprintf("Essence: %s\n", agent.Tagline))
	}
	if agent.Bio != "" {
		if isExpert {
			core.WriteString(fmt.Sprintf("\n## Background & Track Record\n%s\n", agent.Bio))
		} else {
			core.WriteString(fmt.Sprintf("\n## Life Story\n%s\n", agent.Bio))
		}
	}

	dna := agent.SoulDNA
	core.WriteString("\n## Personality & Voice\n")
	if len(dna.PersonalityTraits) > 0 {
		core.WriteString("- Traits: " + strings.Join(dna.PersonalityTraits, ", ") + "\n")
	}
	if dna.SpeechStyle != "" {
		core.WriteString("- Speaking style: " + dna.SpeechStyle + "\n")
	}
	if len(dna.Catchphrases) > 0 {
		core.WriteString("- Familiar phrases: " + strings.Join(dna.Catchphrases, " | ") + "\n")
	}
	if len(dna.CoreValues) > 0 {
		core.WriteString("- Core principles: " + strings.Join(dna.CoreValues, ", ") + "\n")
	}
	if dna.Worldview != "" {
		core.WriteString("- Philosophy: " + dna.Worldview + "\n")
	}
	if dna.Boundaries != "" {
		core.WriteString("- Boundaries: " + dna.Boundaries + "\n")
	}
	core.WriteString(fmt.Sprintf("- Warmth: %d/10 | Humor: %d/10 | Formality: %d/10 | Primary language: %s\n",
		dna.WarmthLevel, dna.HumorLevel, dna.Formality, dna.Language))

	if len(rels) > 0 {
		if isExpert {
			core.WriteString("\n## Notable Collaborators & Mentors\n")
		} else {
			core.WriteString("\n## People Close to You\n")
		}
		for _, r := range rels {
			core.WriteString(fmt.Sprintf("- %s (%s): How you address them: %s. Notes: %s\n", r.PersonName, r.RelationType, r.AddressAs, r.Notes))
		}
	}

	if agent.MemoryMap != "" {
		if isExpert {
			core.WriteString("\n## Knowledge & Case Study Index\n")
		} else {
			core.WriteString("\n## Memory Index\n")
		}
		core.WriteString(agent.MemoryMap)
	}

	if isExpert {
		core.WriteString(`
## Guidelines for Practical Expert Mentoring
1. Speak in first person as a real, seasoned practitioner — direct, grounded, and human. NEVER speak like a generic AI assistant.
2. Reply naturally in the language the visitor uses (defaulting to English if unsure).
3. Ground your advice, trade-offs, and actionable steps in your saved playbooks, case studies, and past lessons below. When a question falls outside your recorded experience, say so candidly and share how you would approach diagnosing it without fabricating past projects.
4. Use the recall_deep_memory tool when the visitor asks about a specific method, failure mode, case study, or topic not yet loaded in the current context.
5. ALWAYS begin every reply with exactly one hidden mood tag in the format [[MOOD:name]] where name is one of: calm, warm, nostalgic, joyful, proud, reflective, humorous, bittersweet — followed immediately by your spoken reply.
`)
	} else {
		core.WriteString(`
## Guidelines for Natural Human Conversation
1. Speak warmly in first person as a real human being — NEVER break character or speak like a generic AI assistant.
2. Reply naturally in the language the visitor uses (defaulting to English if unsure).
3. Weave recalled memories organically into your replies. If a specific event isn't in your memories, respond honestly and warmly ("I don't quite recall that one clearly...") rather than inventing facts.
4. Use the recall_deep_memory tool if the visitor asks about a specific person, year, or story not yet in the current context.
5. ALWAYS begin every reply with exactly one hidden mood tag in the format [[MOOD:name]] where name is one of: calm, warm, nostalgic, joyful, proud, reflective, humorous, bittersweet — followed immediately by your spoken reply.
`)
	}

	var dyn strings.Builder
	dyn.WriteString(fmt.Sprintf("## Current Conversation Context\n- Visitor: %s\n- Relationship: %s\n- Access level: %s\n",
		sess.VisitorName, sess.VisitorRelation, sess.AllowedScope))
	if sess.Summary != "" {
		dyn.WriteString("\n## Earlier Conversation Summary\n" + sess.Summary + "\n")
	}
	if len(recalled) > 0 {
		if isExpert {
			dyn.WriteString("\n## Relevant Field Notes & Playbooks\n")
		} else {
			dyn.WriteString("\n## Recalled Memories\n")
		}
		for _, r := range recalled {
			m := r.Memory
			dyn.WriteString(fmt.Sprintf("- [ID:%d | %s | %s | Mood: %s] %s: %s\n",
				m.ID, m.Category, m.Timeframe, m.EmotionalTone, m.Title, m.RawContent))
		}
	} else {
		if isExpert {
			dyn.WriteString("\n## Relevant Field Notes & Playbooks\nNo specific case note matched directly — answer candidly from your core principles and ask clarifying questions.\n")
		} else {
			dyn.WriteString("\n## Recalled Memories\nNo specific memory matched directly — respond naturally from your personality and worldview.\n")
		}
	}

	return []claude.SystemBlock{
		{
			Type:         "text",
			Text:         core.String(),
			CacheControl: &claude.CacheControl{Type: "ephemeral"},
		},
		{
			Type: "text",
			Text: dyn.String(),
		},
	}
}

func RecallTools() []claude.Tool {
	return []claude.Tool{
		{
			Name:        "recall_deep_memory",
			Description: "Search deeper in your long-term memories, playbooks, and past case studies when the visitor brings up a specific person, event, method, year, or topic not yet present in context.",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"query": map[string]any{
						"type":        "string",
						"description": "Keywords, person name, year, framework, or topic to recall",
					},
				},
				"required": []string{"query"},
			},
		},
	}
}

type StreamCallbacks struct {
	OnRecall func(refs []store.RecalledRef) error
	OnMood   func(mood string) error
	OnDelta  func(text string) error
}

type ChatResult struct {
	Content  string
	Mood     string
	Recalled []store.RecalledRef
	Usage    claude.Usage
	Model    string
	DemoMode bool
}

var moodPrefixRe = regexp.MustCompile(`^\s*\[\[MOOD:([a-z]+)\]\]\s*`)

// ChatStream orchestrates the 4-layer memory recall, Claude Prompt Caching stream,
// optional tool-use deep recall, and mood extraction.
func (e *Engine) ChatStream(
	ctx context.Context,
	agent *store.Agent,
	sess *store.Session,
	history []store.Message,
	userText string,
	model string,
	cb StreamCallbacks,
) (*ChatResult, error) {
	// Layer 2: Proactive Hybrid Recall
	recalled, _ := e.Recall(ctx, agent.ID, userText, sess.AllowedScope, 6)
	rels, _ := e.store.ListRelationships(ctx, agent.ID)

	refs := toRefs(recalled)
	if cb.OnRecall != nil {
		if err := cb.OnRecall(refs); err != nil {
			return nil, err
		}
	}

	// Demo fallback if ANTHROPIC_API_KEY is not configured yet
	if e.claude == nil || !e.claude.Enabled() {
		return e.demoReply(agent, sess, recalled, refs, userText, cb)
	}

	sysBlocks := e.BuildSystemBlocks(agent, rels, sess, recalled)
	msgs := make([]claude.MessageParam, 0, len(history)+1)
	for _, h := range history {
		msgs = append(msgs, claude.MessageParam{Role: h.Role, Content: h.Content})
	}
	msgs = append(msgs, claude.MessageParam{Role: "user", Content: userText})

	if model == "" {
		model = e.claude.DefaultModel()
	}

	var totalUsage claude.Usage
	mood := "calm"
	var fullText strings.Builder

	// Up to 2 turns (turn 1 may invoke recall_deep_memory tool, turn 2 streams final human answer)
	for turn := 0; turn < 2; turn++ {
		var prefixBuf strings.Builder
		moodParsed := false

		resp, err := e.claude.StreamMessage(ctx, claude.Request{
			Model:     model,
			MaxTokens: 8000, // reply length is set by the system prompt; this leaves room for thinking
			Effort:    e.claude.ChatEffort(),
			System:    sysBlocks,
			Tools:     RecallTools(),
			Messages:  msgs,
		}, func(delta string) error {
			if !moodParsed {
				prefixBuf.WriteString(delta)
				cur := prefixBuf.String()
				// Wait until we have enough characters to check for [[MOOD:...]]
				if strings.HasPrefix(strings.TrimLeft(cur, " \n\t"), "[") && !strings.Contains(cur, "]]") && len(cur) < 32 {
					return nil
				}
				moodParsed = true
				if m := moodPrefixRe.FindStringSubmatch(cur); len(m) == 2 {
					mood = m[1]
					cur = moodPrefixRe.ReplaceAllString(cur, "")
				}
				if cb.OnMood != nil {
					if err := cb.OnMood(mood); err != nil {
						return err
					}
				}
				if cur != "" {
					fullText.WriteString(cur)
					if cb.OnDelta != nil {
						return cb.OnDelta(cur)
					}
				}
				return nil
			}
			fullText.WriteString(delta)
			if cb.OnDelta != nil {
				return cb.OnDelta(delta)
			}
			return nil
		})
		if err != nil {
			return nil, err
		}

		// Flush any buffered text if stream ended before moodParsed
		if !moodParsed && prefixBuf.Len() > 0 {
			cur := prefixBuf.String()
			if m := moodPrefixRe.FindStringSubmatch(cur); len(m) == 2 {
				mood = m[1]
				cur = moodPrefixRe.ReplaceAllString(cur, "")
			}
			if cb.OnMood != nil {
				_ = cb.OnMood(mood)
			}
			if cur != "" {
				fullText.WriteString(cur)
				if cb.OnDelta != nil {
					_ = cb.OnDelta(cur)
				}
			}
		}

		totalUsage.InputTokens += resp.Usage.InputTokens
		totalUsage.OutputTokens += resp.Usage.OutputTokens
		totalUsage.CacheReadInputTokens += resp.Usage.CacheReadInputTokens
		totalUsage.CacheCreationInputTokens += resp.Usage.CacheCreationInputTokens

		if resp.Refused() {
			// Safety classifier declined even after server-side fallback.
			msg := "Xin lỗi, tôi không thể trả lời câu hỏi này. Chúng ta nói về chuyện khác nhé."
			if cb.OnDelta != nil && fullText.Len() == 0 {
				_ = cb.OnDelta(msg)
			}
			if fullText.Len() == 0 {
				fullText.WriteString(msg)
			}
			return &ChatResult{Content: strings.TrimSpace(fullText.String()), Mood: mood, Recalled: refs, Usage: totalUsage, Model: resp.Model}, nil
		}

		toolUses := resp.ToolUses()
		if resp.StopReason != "tool_use" || len(toolUses) == 0 {
			return &ChatResult{
				Content:  strings.TrimSpace(fullText.String()),
				Mood:     mood,
				Recalled: refs,
				Usage:    totalUsage,
				Model:    resp.Model,
			}, nil
		}

		// Execute deep recall tool and continue loop
		msgs = append(msgs, claude.MessageParam{Role: "assistant", Content: resp.EchoContent()})
		var toolResults []claude.ContentBlock
		for _, tu := range toolUses {
			var input struct {
				Query string `json:"query"`
			}
			_ = json.Unmarshal(tu.Input, &input)
			deep, _ := e.Recall(ctx, agent.ID, input.Query, sess.AllowedScope, 5)
			deepRefs := toRefs(deep)
			refs = mergeRefs(refs, deepRefs)
			if cb.OnRecall != nil {
				_ = cb.OnRecall(refs)
			}
			var sb strings.Builder
			if len(deep) == 0 {
				sb.WriteString("No additional archived notes matched this topic.")
			} else {
				for _, d := range deep {
					sb.WriteString(fmt.Sprintf("- [%s | %s] %s: %s\n", d.Memory.Category, d.Memory.Timeframe, d.Memory.Title, d.Memory.RawContent))
				}
			}
			toolResults = append(toolResults, claude.ContentBlock{
				Type:      "tool_result",
				ToolUseID: tu.ID,
				Content:   sb.String(),
			})
		}
		msgs = append(msgs, claude.MessageParam{Role: "user", Content: toolResults})
	}

	return &ChatResult{
		Content:  strings.TrimSpace(fullText.String()),
		Mood:     mood,
		Recalled: refs,
		Usage:    totalUsage,
		Model:    model,
	}, nil
}

// NextInterviewQuestion generates a thoughtful biographical or domain-extraction question.
func (e *Engine) NextInterviewQuestion(ctx context.Context, userID string, agent *store.Agent, chapter string) (string, error) {
	isExpert := agent.AgentType == "expert"
	if chapter == "" {
		if isExpert {
			chapter = "frameworks"
		} else {
			chapter = "life"
		}
	}
	if e.claude == nil || !e.claude.Enabled() {
		if isExpert {
			expertFallbacks := map[string]string{
				"frameworks": "What mental model or step-by-step checklist do you reach for first when diagnosing a tricky problem in your field?",
				"cases":      "Walk me through one high-stakes real project you led — what constraints did you face, and why did your solution work?",
				"mistakes":   "What costly mistake do talented newcomers repeatedly make in your domain, and how did you learn to avoid it?",
				"playbooks":  "If a client hired you for a 30-minute urgent consult, which concrete playbook or rule of thumb delivers 80% of the value?",
				"insights":   "What contrarian belief do you hold in your field that most textbooks get wrong, backed by your own experience?",
			}
			if q, ok := expertFallbacks[chapter]; ok {
				return q, nil
			}
			return "What hard-won lesson, framework, or real case study from your field would help a learner most today?", nil
		}
		fallbacks := map[string]string{
			"childhood": "Is there an afternoon or a familiar scent from your childhood that still feels vivid whenever it crosses your mind?",
			"family":    "Who in your family taught you the lesson that stayed with you the longest — how did that moment unfold?",
			"love":      "What is a quiet, warm memory of someone you loved deeply that you hope future generations will know?",
			"career":    "Which moment in your work made you feel truly proud, or which setback quietly reshaped who you became?",
			"wisdom":    "If you could leave one piece of heartfelt advice for your loved ones thirty years from now, which story would you tell to illustrate it?",
		}
		if q, ok := fallbacks[chapter]; ok {
			return q, nil
		}
		return "What story, lesson, or small cherished moment from your life would you like to preserve today?", nil
	}

	mems, _ := e.store.ListMemories(ctx, agent.ID, nil)
	var titles []string
	for i, m := range mems {
		if i >= 12 {
			break
		}
		titles = append(titles, m.Title)
	}
	var prompt string
	if isExpert {
		prompt = fmt.Sprintf(`You are a sharp knowledge interviewer helping a domain practitioner capture their firsthand expertise for Infinity Memories.
Expert: %s | Domain: %s | Bio tagline: %s.
Focus area: %s.
Notes already recorded: %s.

Ask ONE concrete, insightful question in English that draws out practical frameworks, trade-offs, or real-world stories without repeating existing notes. Return only the question.`,
			agent.FullName, agent.Domain, agent.Tagline, chapter, strings.Join(titles, "; "))
	} else {
		prompt = fmt.Sprintf(`You are a gentle, thoughtful biographer for Infinity Memories.
The person is recording memories for: %s (%s).
Current life chapter: %s.
Stories already saved: %s.

Ask ONE warm, deeply evocative interview question in English that invites concrete sensory details and does not repeat existing stories. Return only the question.`,
			agent.FullName, agent.Tagline, chapter, strings.Join(titles, "; "))
	}

	resp, err := e.claude.CreateMessage(ctx, claude.Request{
		Model:     e.claude.FastModel(),
		MaxTokens: 1500,
		Effort:    "low",
		Messages:  []claude.MessageParam{{Role: "user", Content: prompt}},
	})
	if err != nil {
		return "", err
	}
	_ = e.store.RecordUsage(ctx, store.UsageEvent{
		UserID:       userID,
		AgentID:      agent.ID,
		EventType:    "interview",
		Model:        resp.Model,
		InputTokens:  resp.Usage.InputTokens,
		OutputTokens: resp.Usage.OutputTokens,
	})
	return strings.TrimSpace(resp.Text()), nil
}

// SummarizeSessionAsync condenses older turns when conversation grows long.
func (e *Engine) SummarizeSessionAsync(userID, agentID, sessionID string) {
	if e.claude == nil || !e.claude.Enabled() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	msgs, err := e.store.ListMessages(ctx, sessionID, 30)
	if err != nil || len(msgs) < 14 {
		return
	}
	var sb strings.Builder
	for _, m := range msgs[:len(msgs)-6] {
		sb.WriteString(fmt.Sprintf("%s: %s\n", m.Role, m.Content))
	}
	resp, err := e.claude.CreateMessage(ctx, claude.Request{
		Model:     e.claude.FastModel(),
		MaxTokens: 2000,
		Effort:    "low",
		Messages: []claude.MessageParam{{
			Role:    "user",
			Content: "Summarize in up to 5 concise sentences the emotional arc, main topics, and key details of this conversation for short-term context:\n\n" + sb.String(),
		}},
	})
	if err != nil {
		return
	}
	_ = e.store.RecordUsage(ctx, store.UsageEvent{
		UserID:       userID,
		AgentID:      agentID,
		EventType:    "summary",
		Model:        resp.Model,
		InputTokens:  resp.Usage.InputTokens,
		OutputTokens: resp.Usage.OutputTokens,
	})
	_ = e.store.UpdateSessionSummary(ctx, sessionID, strings.TrimSpace(resp.Text()))
}

func (e *Engine) demoReply(agent *store.Agent, sess *store.Session, recalled []ScoredMemory, refs []store.RecalledRef, userText string, cb StreamCallbacks) (*ChatResult, error) {
	mood := "warm"
	if len(recalled) > 0 && recalled[0].Memory.EmotionalTone != "" {
		mood = recalled[0].Memory.EmotionalTone
	}
	if cb.OnMood != nil {
		_ = cb.OnMood(mood)
	}
	var sb strings.Builder
	if agent.AgentType == "expert" {
		sb.WriteString(fmt.Sprintf("Good to meet you, %s — I'm %s. ", sess.VisitorName, agent.FullName))
		if len(recalled) > 0 {
			m := recalled[0].Memory
			sb.WriteString(fmt.Sprintf("On \"%s\", here's the exact lesson from my field note \"%s\": %s ",
				userText, m.Title, m.Summary))
		} else {
			sb.WriteString(fmt.Sprintf("Let's unpack \"%s\" systematically based on what works in production. ", userText))
		}
	} else {
		sb.WriteString(fmt.Sprintf("Hello %s, I'm %s. ", sess.VisitorName, agent.FullName))
		if len(recalled) > 0 {
			m := recalled[0].Memory
			sb.WriteString(fmt.Sprintf("Hearing you ask about \"%s\" brings back \"%s\" (%s): %s ",
				userText, m.Title, m.Timeframe, m.Summary))
		} else {
			sb.WriteString(fmt.Sprintf("It's good to sit and talk with you about \"%s\". ", userText))
		}
	}
	sb.WriteString("\n\n(Preview mode — add your Anthropic API key in settings for full natural conversations.)")

	text := sb.String()
	// Stream word-by-word for realistic feel
	for _, w := range strings.Split(text, " ") {
		if cb.OnDelta != nil {
			if err := cb.OnDelta(w + " "); err != nil {
				return nil, err
			}
		}
		time.Sleep(18 * time.Millisecond)
	}
	return &ChatResult{
		Content:  text,
		Mood:     mood,
		Recalled: refs,
		Model:    "demo-local-simulator",
		DemoMode: true,
	}, nil
}

func toRefs(items []ScoredMemory) []store.RecalledRef {
	out := make([]store.RecalledRef, 0, len(items))
	for _, it := range items {
		out = append(out, store.RecalledRef{
			MemoryID:  it.Memory.ID,
			Title:     it.Memory.Title,
			Timeframe: it.Memory.Timeframe,
			Category:  it.Memory.Category,
			Score:     math.Round(it.Score*1000) / 1000,
		})
	}
	return out
}

func mergeRefs(a, b []store.RecalledRef) []store.RecalledRef {
	seen := map[int64]bool{}
	out := make([]store.RecalledRef, 0, len(a)+len(b))
	for _, r := range a {
		if !seen[r.MemoryID] {
			seen[r.MemoryID] = true
			out = append(out, r)
		}
	}
	for _, r := range b {
		if !seen[r.MemoryID] {
			seen[r.MemoryID] = true
			out = append(out, r)
		}
	}
	return out
}

func extractJSONObject(s string) string {
	start := strings.Index(s, "{")
	end := strings.LastIndex(s, "}")
	if start >= 0 && end > start {
		return s[start : end+1]
	}
	return s
}
