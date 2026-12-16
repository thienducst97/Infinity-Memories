package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

var nonSlug = regexp.MustCompile(`[^a-z0-9-]+`)

func makeSlug(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	replacer := strings.NewReplacer(
		"á", "a", "à", "a", "ả", "a", "ã", "a", "ạ", "a", "ă", "a", "ắ", "a", "ằ", "a", "ẳ", "a", "ẵ", "a", "ặ", "a",
		"â", "a", "ấ", "a", "ầ", "a", "ẩ", "a", "ẫ", "a", "ậ", "a",
		"é", "e", "è", "e", "ẻ", "e", "ẽ", "e", "ẹ", "e", "ê", "e", "ế", "e", "ề", "e", "ể", "e", "ễ", "e", "ệ", "e",
		"í", "i", "ì", "i", "ỉ", "i", "ĩ", "i", "ị", "i",
		"ó", "o", "ò", "o", "ỏ", "o", "õ", "o", "ọ", "o", "ô", "o", "ố", "o", "ồ", "o", "ổ", "o", "ỗ", "o", "ộ", "o",
		"ơ", "o", "ớ", "o", "ờ", "o", "ở", "o", "ỡ", "o", "ợ", "o",
		"ú", "u", "ù", "u", "ủ", "u", "ũ", "u", "ụ", "u", "ư", "u", "ứ", "u", "ừ", "u", "ử", "u", "ữ", "u", "ự", "u",
		"ý", "y", "ỳ", "y", "ỷ", "y", "ỹ", "y", "ỵ", "y", "đ", "d", " ", "-",
	)
	s = replacer.Replace(s)
	s = nonSlug.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if s == "" {
		s = "soul"
	}
	return s + "-" + uuid.NewString()[:6]
}

// --- Agents ---

func (s *Store) CreateAgent(ctx context.Context, a *Agent) (*Agent, error) {
	a.ID = "agt_" + uuid.NewString()[:12]
	if strings.TrimSpace(a.Slug) == "" {
		a.Slug = makeSlug(a.FullName)
	}
	if a.AvatarHue == "" {
		a.AvatarHue = "cyan"
	}
	if a.Visibility == "" {
		a.Visibility = "private"
	}
	if a.AgentType != "expert" {
		a.AgentType = "memory"
	}
	if a.AccessDurationDays <= 0 {
		a.AccessDurationDays = 30
	}
	if a.FreePreviewMessages < 0 {
		a.FreePreviewMessages = 0
	}
	if a.PlatformFeeBps <= 0 || a.PlatformFeeBps > 5000 {
		a.PlatformFeeBps = s.GetDefaultPlatformFeeBps(ctx)
	}
	if a.SoulDNA.Language == "" {
		a.SoulDNA.Language = "English"
	}
	if a.SoulDNA.ResponsePace == "" {
		a.SoulDNA.ResponsePace = "natural"
	}
	if a.SoulDNA.WarmthLevel == 0 {
		a.SoulDNA.WarmthLevel = 7
	}
	if a.SoulDNA.HumorLevel == 0 {
		a.SoulDNA.HumorLevel = 5
	}
	if a.SoulDNA.Formality == 0 {
		a.SoulDNA.Formality = 4
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO agents (
			id, user_id, slug, full_name, birth_year, tagline, bio,
			soul_dna_json, memory_map, voice_id, voice_name, avatar_hue, visibility, access_code,
			agent_type, domain, is_paid, price_ckb_shannons, price_susd_base,
			access_duration_days, free_preview_messages, creator_wallet, platform_fee_bps
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, a.ID, a.UserID, a.Slug, a.FullName, a.BirthYear, a.Tagline, a.Bio,
		mustJSON(a.SoulDNA), a.MemoryMap, a.VoiceID, a.VoiceName, a.AvatarHue, a.Visibility, a.AccessCode,
		a.AgentType, strings.TrimSpace(a.Domain), boolInt(a.IsPaid), a.PriceCKBShannons, a.PriceSUSDBase,
		a.AccessDurationDays, a.FreePreviewMessages, strings.TrimSpace(a.CreatorWallet), a.PlatformFeeBps)
	if err != nil {
		return nil, err
	}
	return s.GetAgentByID(ctx, a.ID)
}

func (s *Store) UpdateAgent(ctx context.Context, a *Agent) (*Agent, error) {
	if a.AgentType != "expert" {
		a.AgentType = "memory"
	}
	if a.AccessDurationDays <= 0 {
		a.AccessDurationDays = 30
	}
	if a.FreePreviewMessages < 0 {
		a.FreePreviewMessages = 0
	}
	if a.PlatformFeeBps < 0 || a.PlatformFeeBps > 5000 {
		a.PlatformFeeBps = s.GetDefaultPlatformFeeBps(ctx)
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE agents SET
			full_name=?, birth_year=?, tagline=?, bio=?, soul_dna_json=?,
			voice_id=?, voice_name=?, avatar_hue=?, visibility=?, access_code=?,
			agent_type=?, domain=?, is_paid=?, price_ckb_shannons=?, price_susd_base=?,
			access_duration_days=?, free_preview_messages=?, creator_wallet=?, platform_fee_bps=?,
			updated_at=CURRENT_TIMESTAMP
		WHERE id=? AND user_id=?
	`, a.FullName, a.BirthYear, a.Tagline, a.Bio, mustJSON(a.SoulDNA),
		a.VoiceID, a.VoiceName, a.AvatarHue, a.Visibility, a.AccessCode,
		a.AgentType, strings.TrimSpace(a.Domain), boolInt(a.IsPaid), a.PriceCKBShannons, a.PriceSUSDBase,
		a.AccessDurationDays, a.FreePreviewMessages, strings.TrimSpace(a.CreatorWallet), a.PlatformFeeBps,
		a.ID, a.UserID)
	if err != nil {
		return nil, err
	}
	return s.GetAgentByID(ctx, a.ID)
}

func (s *Store) UpdateAgentMemoryMap(ctx context.Context, agentID, memoryMap string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE agents SET memory_map=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`, memoryMap, agentID)
	return err
}

func (s *Store) UpdateAgentVoice(ctx context.Context, agentID, userID, voiceID, voiceName string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE agents SET voice_id=?, voice_name=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?`, voiceID, voiceName, agentID, userID)
	return err
}

func (s *Store) DeleteAgent(ctx context.Context, agentID, userID string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM agents WHERE id=? AND user_id=?`, agentID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) CountUserAgents(ctx context.Context, userID string) (int, error) {
	var c int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM agents WHERE user_id=?`, userID).Scan(&c)
	return c, err
}

func (s *Store) GetAgentByID(ctx context.Context, id string) (*Agent, error) {
	row := s.db.QueryRowContext(ctx, agentSelectSQL+` WHERE a.id = ?`, id)
	a, err := scanAgent(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return a, err
}

func (s *Store) GetAgentBySlug(ctx context.Context, slug string) (*Agent, error) {
	row := s.db.QueryRowContext(ctx, agentSelectSQL+` WHERE a.slug = ?`, slug)
	a, err := scanAgent(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return a, err
}

func (s *Store) ListUserAgents(ctx context.Context, userID string) ([]Agent, error) {
	rows, err := s.db.QueryContext(ctx, agentSelectSQL+` WHERE a.user_id = ? ORDER BY a.updated_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Agent
	for rows.Next() {
		a, err := scanAgent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

func (s *Store) ListPublicAgents(ctx context.Context, limit int) ([]Agent, error) {
	return s.ListPublicAgentsByType(ctx, "", limit)
}

func (s *Store) ListPublicAgentsByType(ctx context.Context, agentType string, limit int) ([]Agent, error) {
	if limit <= 0 {
		limit = 24
	}
	q := agentSelectSQL + ` WHERE a.visibility = 'public'`
	var args []any
	if agentType == "memory" || agentType == "expert" {
		q += ` AND a.agent_type = ?`
		args = append(args, agentType)
	}
	q += ` ORDER BY a.updated_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Agent
	for rows.Next() {
		a, err := scanAgent(rows)
		if err != nil {
			return nil, err
		}
		a.AccessCode = ""
		out = append(out, *a)
	}
	return out, rows.Err()
}

const agentSelectSQL = `
SELECT a.id, a.user_id, a.slug, a.full_name, a.birth_year, a.tagline, a.bio,
	a.soul_dna_json, a.memory_map, a.voice_id, a.voice_name, a.avatar_hue,
	a.visibility, a.access_code,
	a.agent_type, a.domain, a.is_paid, a.price_ckb_shannons, a.price_susd_base,
	a.access_duration_days, a.free_preview_messages, a.creator_wallet, a.platform_fee_bps,
	a.created_at, a.updated_at,
	(SELECT COUNT(*) FROM memories m WHERE m.agent_id = a.id) AS memory_count,
	(SELECT COUNT(*) FROM memory_anchors ma WHERE ma.agent_id = a.id) AS anchor_count,
	(SELECT COUNT(DISTINCT ap.user_id) FROM agent_passes ap WHERE ap.agent_id = a.id AND ap.expires_at > CURRENT_TIMESTAMP) AS subscriber_count
FROM agents a`

func scanAgent(sc scanner) (*Agent, error) {
	var a Agent
	var dnaRaw string
	var isPaid int
	err := sc.Scan(
		&a.ID, &a.UserID, &a.Slug, &a.FullName, &a.BirthYear, &a.Tagline, &a.Bio,
		&dnaRaw, &a.MemoryMap, &a.VoiceID, &a.VoiceName, &a.AvatarHue,
		&a.Visibility, &a.AccessCode,
		&a.AgentType, &a.Domain, &isPaid, &a.PriceCKBShannons, &a.PriceSUSDBase,
		&a.AccessDurationDays, &a.FreePreviewMessages, &a.CreatorWallet, &a.PlatformFeeBps,
		&a.CreatedAt, &a.UpdatedAt,
		&a.MemoryCount, &a.AnchorCount, &a.SubscriberCount,
	)
	if err != nil {
		return nil, err
	}
	a.IsPaid = isPaid != 0
	if a.AgentType == "" {
		a.AgentType = "memory"
	}
	_ = json.Unmarshal([]byte(dnaRaw), &a.SoulDNA)
	a.HasCode = a.AccessCode != ""
	return &a, nil
}

// --- Memories ---

func (s *Store) CreateMemory(ctx context.Context, m *Memory) (*Memory, error) {
	if m.Category == "" {
		m.Category = "anecdote"
	}
	if m.EmotionalTone == "" {
		m.EmotionalTone = "calm"
	}
	if m.Importance < 1 || m.Importance > 10 {
		m.Importance = 5
	}
	if m.PrivacyScope == "" {
		m.PrivacyScope = "public"
	}
	if m.People == nil {
		m.People = []string{}
	}
	if m.Tags == nil {
		m.Tags = []string{}
	}
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO memories (
			agent_id, category, timeframe, title, summary, raw_content,
			emotional_tone, importance, privacy_scope, people_json, tags_json,
			embedding, embedding_model
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, m.AgentID, m.Category, m.Timeframe, m.Title, m.Summary, m.RawContent,
		m.EmotionalTone, m.Importance, m.PrivacyScope, mustJSON(m.People), mustJSON(m.Tags),
		EncodeFloat32s(m.Embedding), m.EmbeddingModel)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return s.GetMemory(ctx, id)
}

func (s *Store) UpdateMemoryEmbedding(ctx context.Context, id int64, emb []float32, model string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE memories SET embedding=?, embedding_model=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
		EncodeFloat32s(emb), model, id)
	return err
}

// CountMemoriesNeedingEmbedding counts memories without a vector from `model`.
func (s *Store) CountMemoriesNeedingEmbedding(ctx context.Context, model string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM memories
		WHERE embedding IS NULL OR length(embedding) = 0 OR embedding_model != ?`, model).Scan(&n)
	return n, err
}

// ListMemoriesNeedingEmbedding returns memories with no embedding, or one made
// by a different embedding model than `model`, oldest first.
func (s *Store) ListMemoriesNeedingEmbedding(ctx context.Context, model string, limit int) ([]Memory, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, agent_id, category, timeframe, title, summary, raw_content,
			emotional_tone, importance, privacy_scope, people_json, tags_json,
			embedding, embedding_model, created_at, updated_at
		FROM memories WHERE embedding IS NULL OR length(embedding) = 0 OR embedding_model != ?
		ORDER BY id LIMIT ?`, model, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Memory
	for rows.Next() {
		m, err := scanMemory(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *m)
	}
	return out, rows.Err()
}

func (s *Store) UpdateMemory(ctx context.Context, m *Memory) (*Memory, error) {
	_, err := s.db.ExecContext(ctx, `
		UPDATE memories SET
			category=?, timeframe=?, title=?, summary=?, raw_content=?,
			emotional_tone=?, importance=?, privacy_scope=?, people_json=?, tags_json=?,
			updated_at=CURRENT_TIMESTAMP
		WHERE id=? AND agent_id=?
	`, m.Category, m.Timeframe, m.Title, m.Summary, m.RawContent,
		m.EmotionalTone, m.Importance, m.PrivacyScope, mustJSON(m.People), mustJSON(m.Tags),
		m.ID, m.AgentID)
	if err != nil {
		return nil, err
	}
	return s.GetMemory(ctx, m.ID)
}

func (s *Store) DeleteMemory(ctx context.Context, agentID string, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM memories WHERE id=? AND agent_id=?`, id, agentID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) GetMemory(ctx context.Context, id int64) (*Memory, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT id, agent_id, category, timeframe, title, summary, raw_content,
			emotional_tone, importance, privacy_scope, people_json, tags_json,
			embedding, embedding_model, created_at, updated_at
		FROM memories WHERE id = ?`, id)
	m, err := scanMemory(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return m, err
}

func (s *Store) ListMemories(ctx context.Context, agentID string, scopes []string) ([]Memory, error) {
	q := `SELECT id, agent_id, category, timeframe, title, summary, raw_content,
			emotional_tone, importance, privacy_scope, people_json, tags_json,
			embedding, embedding_model, created_at, updated_at
		FROM memories WHERE agent_id = ?`
	args := []any{agentID}
	if len(scopes) > 0 {
		ph := make([]string, len(scopes))
		for i, sc := range scopes {
			ph[i] = "?"
			args = append(args, sc)
		}
		q += ` AND privacy_scope IN (` + strings.Join(ph, ",") + `)`
	}
	q += ` ORDER BY importance DESC, created_at DESC`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Memory
	for rows.Next() {
		m, err := scanMemory(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *m)
	}
	return out, rows.Err()
}

func (s *Store) CountUserMemories(ctx context.Context, userID string) (int, error) {
	var c int
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM memories m
		JOIN agents a ON a.id = m.agent_id
		WHERE a.user_id = ?`, userID).Scan(&c)
	return c, err
}

// SearchMemoriesFTS runs SQLite FTS5 BM25 keyword search scoped to agent + allowed privacy scopes.
func (s *Store) SearchMemoriesFTS(ctx context.Context, agentID, ftsQuery string, scopes []string, limit int) ([]int64, error) {
	ftsQuery = sanitizeFTSQuery(ftsQuery)
	if ftsQuery == "" {
		return nil, nil
	}
	if limit <= 0 {
		limit = 15
	}
	q := `SELECT m.id FROM memories_fts f
		JOIN memories m ON m.id = f.rowid
		WHERE memories_fts MATCH ? AND m.agent_id = ?`
	args := []any{ftsQuery, agentID}
	if len(scopes) > 0 {
		ph := make([]string, len(scopes))
		for i, sc := range scopes {
			ph[i] = "?"
			args = append(args, sc)
		}
		q += ` AND m.privacy_scope IN (` + strings.Join(ph, ",") + `)`
	}
	q += ` ORDER BY bm25(memories_fts) ASC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func sanitizeFTSQuery(raw string) string {
	// Keep alphanumeric & unicode words, join with OR for broad recall
	var tokens []string
	var cur strings.Builder
	for _, r := range raw {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r >= 128 {
			cur.WriteRune(r)
		} else if cur.Len() > 0 {
			w := cur.String()
			if len([]rune(w)) >= 2 {
				tokens = append(tokens, `"`+w+`"`)
			}
			cur.Reset()
		}
	}
	if cur.Len() > 0 {
		w := cur.String()
		if len([]rune(w)) >= 2 {
			tokens = append(tokens, `"`+w+`"`)
		}
	}
	if len(tokens) == 0 {
		return ""
	}
	if len(tokens) > 10 {
		tokens = tokens[:10]
	}
	return strings.Join(tokens, " OR ")
}

func scanMemory(sc scanner) (*Memory, error) {
	var m Memory
	var peopleRaw, tagsRaw string
	var embBytes []byte
	err := sc.Scan(
		&m.ID, &m.AgentID, &m.Category, &m.Timeframe, &m.Title, &m.Summary, &m.RawContent,
		&m.EmotionalTone, &m.Importance, &m.PrivacyScope, &peopleRaw, &tagsRaw,
		&embBytes, &m.EmbeddingModel, &m.CreatedAt, &m.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(peopleRaw), &m.People)
	_ = json.Unmarshal([]byte(tagsRaw), &m.Tags)
	if m.People == nil {
		m.People = []string{}
	}
	if m.Tags == nil {
		m.Tags = []string{}
	}
	m.Embedding = DecodeFloat32s(embBytes)
	return &m, nil
}

// --- Relationships ---

func (s *Store) CreateRelationship(ctx context.Context, r *Relationship) (*Relationship, error) {
	r.ID = "rel_" + uuid.NewString()[:12]
	if r.AccessScope == "" {
		r.AccessScope = "friends"
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO relationships (id, agent_id, person_name, relation_type, address_as, notes, access_scope)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, r.ID, r.AgentID, r.PersonName, r.RelationType, r.AddressAs, r.Notes, r.AccessScope)
	if err != nil {
		return nil, err
	}
	r.CreatedAt = time.Now().UTC()
	return r, nil
}

func (s *Store) ListRelationships(ctx context.Context, agentID string) ([]Relationship, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, agent_id, person_name, relation_type, address_as, notes, access_scope, created_at
		FROM relationships WHERE agent_id = ? ORDER BY created_at DESC`, agentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Relationship
	for rows.Next() {
		var r Relationship
		if err := rows.Scan(&r.ID, &r.AgentID, &r.PersonName, &r.RelationType, &r.AddressAs, &r.Notes, &r.AccessScope, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) DeleteRelationship(ctx context.Context, agentID, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM relationships WHERE id=? AND agent_id=?`, id, agentID)
	return err
}

// --- Sessions & Messages ---

func (s *Store) CreateSession(ctx context.Context, sess *Session) (*Session, error) {
	sess.ID = "ses_" + uuid.NewString()[:12]
	if sess.VisitorName == "" {
		sess.VisitorName = "Guest"
	}
	if sess.VisitorRelation == "" {
		sess.VisitorRelation = "public"
	}
	if sess.AllowedScope == "" {
		sess.AllowedScope = "public"
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO sessions (id, agent_id, user_id, visitor_name, visitor_relation, allowed_scope)
		VALUES (?, ?, ?, ?, ?, ?)
	`, sess.ID, sess.AgentID, sess.UserID, sess.VisitorName, sess.VisitorRelation, sess.AllowedScope)
	if err != nil {
		return nil, err
	}
	return s.GetSession(ctx, sess.ID)
}

func (s *Store) GetSession(ctx context.Context, id string) (*Session, error) {
	var sess Session
	err := s.db.QueryRowContext(ctx, `
		SELECT id, agent_id, user_id, visitor_name, visitor_relation, allowed_scope, summary, message_count, created_at, updated_at
		FROM sessions WHERE id=?`, id).Scan(
		&sess.ID, &sess.AgentID, &sess.UserID, &sess.VisitorName, &sess.VisitorRelation,
		&sess.AllowedScope, &sess.Summary, &sess.MessageCount, &sess.CreatedAt, &sess.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &sess, err
}

func (s *Store) ListAgentSessions(ctx context.Context, agentID, userID string) ([]Session, error) {
	q := `SELECT id, agent_id, user_id, visitor_name, visitor_relation, allowed_scope, summary, message_count, created_at, updated_at
		FROM sessions WHERE agent_id = ?`
	args := []any{agentID}
	if userID != "" {
		q += ` AND user_id = ?`
		args = append(args, userID)
	}
	q += ` ORDER BY updated_at DESC LIMIT 30`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Session
	for rows.Next() {
		var sess Session
		if err := rows.Scan(&sess.ID, &sess.AgentID, &sess.UserID, &sess.VisitorName, &sess.VisitorRelation,
			&sess.AllowedScope, &sess.Summary, &sess.MessageCount, &sess.CreatedAt, &sess.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, sess)
	}
	return out, rows.Err()
}

func (s *Store) UpdateSessionSummary(ctx context.Context, sessionID, summary string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE sessions SET summary=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`, summary, sessionID)
	return err
}

func (s *Store) AddMessage(ctx context.Context, m *Message) (*Message, error) {
	if m.Mood == "" {
		m.Mood = "calm"
	}
	if m.Recalled == nil {
		m.Recalled = []RecalledRef{}
	}
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO messages (
			session_id, role, content, mood, recalled_json,
			input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, model_used
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, m.SessionID, m.Role, m.Content, m.Mood, mustJSON(m.Recalled),
		m.InputTokens, m.OutputTokens, m.CacheReadTokens, m.CacheWriteTokens, m.ModelUsed)
	if err != nil {
		return nil, err
	}
	m.ID, _ = res.LastInsertId()
	m.CreatedAt = time.Now().UTC()
	_, _ = s.db.ExecContext(ctx, `UPDATE sessions SET message_count = message_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, m.SessionID)
	return m, nil
}

func (s *Store) ListMessages(ctx context.Context, sessionID string, limit int) ([]Message, error) {
	if limit <= 0 {
		limit = 60
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, session_id, role, content, mood, recalled_json,
			input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, model_used, created_at
		FROM (
			SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?
		) ORDER BY id ASC
	`, sessionID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Message
	for rows.Next() {
		var m Message
		var recRaw string
		if err := rows.Scan(&m.ID, &m.SessionID, &m.Role, &m.Content, &m.Mood, &recRaw,
			&m.InputTokens, &m.OutputTokens, &m.CacheReadTokens, &m.CacheWriteTokens, &m.ModelUsed, &m.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(recRaw), &m.Recalled)
		if m.Recalled == nil {
			m.Recalled = []RecalledRef{}
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) CountSessionUserMessages(ctx context.Context, sessionID string) (int, error) {
	var c int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM messages WHERE session_id = ? AND role = 'user'`, sessionID).Scan(&c)
	return c, err
}
