package store

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schemaSQL string

var ErrNotFound = errors.New("not found")

type Store struct {
	db *sql.DB
}

func Open(dbPath string) (*Store, error) {
	if dbPath != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
			return nil, fmt.Errorf("mkdir db dir: %w", err)
		}
	}
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	// SQLite performs best with a single writer connection in WAL mode for modernc.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schemaSQL); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("apply schema: %w", err)
	}
	s := &Store{db: db}
	if err := s.runAdditiveMigrations(context.Background()); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("run additive migrations: %w", err)
	}
	if err := s.seedTiers(context.Background()); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("seed tiers: %w", err)
	}
	if err := s.seedPlatformSettings(context.Background()); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("seed platform settings: %w", err)
	}
	return s, nil
}

// runAdditiveMigrations safely adds new columns to existing SQLite tables so
// upgrading an existing production database never fails.
func (s *Store) runAdditiveMigrations(ctx context.Context) error {
	existing := map[string]bool{}
	rows, err := s.db.QueryContext(ctx, `PRAGMA table_info(agents)`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var cid int
		var name, colType string
		var notNull int
		var dflt sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dflt, &pk); err == nil {
			existing[name] = true
		}
	}
	_ = rows.Close()

	agentCols := []struct {
		name string
		ddl  string
	}{
		{"agent_type", `ALTER TABLE agents ADD COLUMN agent_type TEXT NOT NULL DEFAULT 'memory'`},
		{"domain", `ALTER TABLE agents ADD COLUMN domain TEXT NOT NULL DEFAULT ''`},
		{"is_paid", `ALTER TABLE agents ADD COLUMN is_paid INTEGER NOT NULL DEFAULT 0`},
		{"price_ckb_shannons", `ALTER TABLE agents ADD COLUMN price_ckb_shannons INTEGER NOT NULL DEFAULT 0`},
		{"price_susd_base", `ALTER TABLE agents ADD COLUMN price_susd_base INTEGER NOT NULL DEFAULT 0`},
		{"access_duration_days", `ALTER TABLE agents ADD COLUMN access_duration_days INTEGER NOT NULL DEFAULT 30`},
		{"free_preview_messages", `ALTER TABLE agents ADD COLUMN free_preview_messages INTEGER NOT NULL DEFAULT 2`},
		{"creator_wallet", `ALTER TABLE agents ADD COLUMN creator_wallet TEXT NOT NULL DEFAULT ''`},
		{"platform_fee_bps", `ALTER TABLE agents ADD COLUMN platform_fee_bps INTEGER NOT NULL DEFAULT 2000`},
	}
	for _, col := range agentCols {
		if !existing[col.name] {
			if _, err := s.db.ExecContext(ctx, col.ddl); err != nil {
				return fmt.Errorf("migrate agents.%s: %w", col.name, err)
			}
		}
	}

	// Move tiers still on retired-generation Claude models to their current
	// successor. Only known old IDs are rewritten, so a model an admin picked
	// deliberately is left alone. Model choice never touches memory data.
	for oldModel, newModel := range legacyClaudeModels {
		if _, err := s.db.ExecContext(ctx,
			`UPDATE tiers SET claude_model = ?, updated_at = CURRENT_TIMESTAMP WHERE claude_model = ?`,
			newModel, oldModel); err != nil {
			return fmt.Errorf("migrate tiers.claude_model: %w", err)
		}
	}
	return nil
}

var legacyClaudeModels = map[string]string{
	"claude-haiku-4-5-20251001":  "claude-haiku-5-5",
	"claude-haiku-4-5":           "claude-haiku-5-5",
	"claude-sonnet-4-5-20250929": "claude-sonnet-5-5",
	"claude-sonnet-4-5":          "claude-sonnet-5-5",
}

func (s *Store) seedPlatformSettings(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('default_platform_fee_bps', '2000')`)
	return err
}

func (s *Store) GetPlatformSetting(ctx context.Context, key, fallback string) string {
	var val string
	if err := s.db.QueryRowContext(ctx, `SELECT value FROM platform_settings WHERE key = ?`, key).Scan(&val); err != nil || strings.TrimSpace(val) == "" {
		return fallback
	}
	return val
}

func (s *Store) SetPlatformSetting(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP
	`, key, value)
	return err
}

func (s *Store) GetDefaultPlatformFeeBps(ctx context.Context) int {
	raw := s.GetPlatformSetting(ctx, "default_platform_fee_bps", "2000")
	bps, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || bps < 0 || bps > 5000 {
		return 2000
	}
	return bps
}

func (s *Store) SetDefaultPlatformFeeBps(ctx context.Context, bps int) error {
	if bps < 0 {
		bps = 0
	}
	if bps > 5000 {
		bps = 5000
	}
	return s.SetPlatformSetting(ctx, "default_platform_fee_bps", strconv.Itoa(bps))
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) DB() *sql.DB {
	return s.db
}

func (s *Store) seedTiers(ctx context.Context) error {
	defaults := []Tier{
		{
			ID:                 "free",
			Name:               "Starter",
			Description:        "Your first memory or expert profile, free forever.",
			MaxAgents:          1,
			MaxMemories:        50,
			DailyMessages:      30,
			ClaudeModel:        "claude-haiku-5-5",
			AllowAnchor:        false,
			AllowVoice:         false,
			AllowPrivacyScopes: false,
			PriceCKBShannons:   0,
			PriceSUSDBase:      0,
			DurationDays:       3650,
			IsActive:           true,
			SortOrder:          1,
		},
		{
			ID:                 "seeker",
			Name:               "Memory Keeper",
			Description:        "Deep archives, family privacy locks & personal voice.",
			MaxAgents:          3,
			MaxMemories:        1500,
			DailyMessages:      300,
			ClaudeModel:        "claude-sonnet-5-5",
			AllowAnchor:        false,
			AllowVoice:         true,
			AllowPrivacyScopes: true,
			PriceCKBShannons:   250_00000000, // 250 CKB
			PriceSUSDBase:      10_00000000,  // 10 SUSD
			DurationDays:       30,
			IsActive:           true,
			SortOrder:          2,
		},
		{
			ID:                 "eternal",
			Name:               "Eternal",
			Description:        "Full legacy scale, voice cloning & CKB authenticity seal.",
			MaxAgents:          10,
			MaxMemories:        20000,
			DailyMessages:      2000,
			ClaudeModel:        "claude-sonnet-5-5",
			AllowAnchor:        true,
			AllowVoice:         true,
			AllowPrivacyScopes: true,
			PriceCKBShannons:   850_00000000, // 850 CKB
			PriceSUSDBase:      35_00000000,  // 35 SUSD
			DurationDays:       30,
			IsActive:           true,
			SortOrder:          3,
		},
	}

	for _, t := range defaults {
		_, err := s.db.ExecContext(ctx, `
			INSERT OR IGNORE INTO tiers (
				id, name, description, max_agents, max_memories, daily_messages,
				claude_model, allow_anchor, allow_voice, allow_privacy_scopes,
				price_ckb_shannons, price_susd_base, duration_days, is_active, sort_order
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`, t.ID, t.Name, t.Description, t.MaxAgents, t.MaxMemories, t.DailyMessages,
			t.ClaudeModel, boolInt(t.AllowAnchor), boolInt(t.AllowVoice), boolInt(t.AllowPrivacyScopes),
			t.PriceCKBShannons, t.PriceSUSDBase, t.DurationDays, boolInt(t.IsActive), t.SortOrder)
		if err != nil {
			return err
		}
		// Automatically upgrade any legacy Vietnamese seeded tier names/descriptions to English
		_, _ = s.db.ExecContext(ctx, `
			UPDATE tiers SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP
			WHERE id = ? AND (
				name IN ('Khởi đầu', 'Lưu giữ ký ức', 'Vĩnh cửu', 'Khởi Nguyên', 'Ký Ức Sâu', 'Vĩnh Hằng')
				OR description LIKE '%ký ức%'
				OR description LIKE '%Lưu trữ%'
				OR description LIKE '%hồ sơ%'
			)
		`, t.Name, t.Description, t.ID)
	}
	return nil
}

func (s *Store) EnsureAdminUser(ctx context.Context, email, password string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" || password == "" {
		return nil
	}
	var exists int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM users WHERE email = ?`, email).Scan(&exists); err != nil {
		return err
	}
	if exists > 0 {
		return nil
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO users (id, email, display_name, password_hash, role, tier_id, status)
		VALUES (?, ?, 'Infinity Architect', ?, 'super_admin', 'eternal', 'active')
	`, "usr_"+uuid.NewString()[:12], email, string(hash))
	return err
}

// --- Tiers ---

func (s *Store) ListTiers(ctx context.Context, onlyActive bool) ([]Tier, error) {
	q := `SELECT id, name, description, max_agents, max_memories, daily_messages, claude_model,
		allow_anchor, allow_voice, allow_privacy_scopes, price_ckb_shannons, price_susd_base,
		duration_days, is_active, sort_order, updated_at FROM tiers`
	if onlyActive {
		q += ` WHERE is_active = 1`
	}
	q += ` ORDER BY sort_order ASC, id ASC`
	rows, err := s.db.QueryContext(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Tier
	for rows.Next() {
		t, err := scanTier(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) GetTier(ctx context.Context, id string) (*Tier, error) {
	row := s.db.QueryRowContext(ctx, `SELECT id, name, description, max_agents, max_memories, daily_messages, claude_model,
		allow_anchor, allow_voice, allow_privacy_scopes, price_ckb_shannons, price_susd_base,
		duration_days, is_active, sort_order, updated_at FROM tiers WHERE id = ?`, id)
	t, err := scanTier(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (s *Store) UpsertTier(ctx context.Context, t Tier) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO tiers (
			id, name, description, max_agents, max_memories, daily_messages,
			claude_model, allow_anchor, allow_voice, allow_privacy_scopes,
			price_ckb_shannons, price_susd_base, duration_days, is_active, sort_order, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			name=excluded.name,
			description=excluded.description,
			max_agents=excluded.max_agents,
			max_memories=excluded.max_memories,
			daily_messages=excluded.daily_messages,
			claude_model=excluded.claude_model,
			allow_anchor=excluded.allow_anchor,
			allow_voice=excluded.allow_voice,
			allow_privacy_scopes=excluded.allow_privacy_scopes,
			price_ckb_shannons=excluded.price_ckb_shannons,
			price_susd_base=excluded.price_susd_base,
			duration_days=excluded.duration_days,
			is_active=excluded.is_active,
			sort_order=excluded.sort_order,
			updated_at=CURRENT_TIMESTAMP
	`, t.ID, t.Name, t.Description, t.MaxAgents, t.MaxMemories, t.DailyMessages,
		t.ClaudeModel, boolInt(t.AllowAnchor), boolInt(t.AllowVoice), boolInt(t.AllowPrivacyScopes),
		t.PriceCKBShannons, t.PriceSUSDBase, t.DurationDays, boolInt(t.IsActive), t.SortOrder)
	return err
}

// --- Users ---

const WalletPlaceholderDomain = "@wallet.infinitymemories.local"

func isWalletOnlyAccount(email, passwordHash string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(email)), WalletPlaceholderDomain) || strings.TrimSpace(passwordHash) == ""
}

func (s *Store) CreateUser(ctx context.Context, email, displayName, passwordHash string) (*User, error) {
	id := "usr_" + uuid.NewString()[:12]
	email = strings.ToLower(strings.TrimSpace(email))
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO users (id, email, display_name, password_hash, role, tier_id, status)
		VALUES (?, ?, ?, ?, 'user', 'free', 'active')
	`, id, email, strings.TrimSpace(displayName), passwordHash)
	if err != nil {
		return nil, err
	}
	return s.GetUserByID(ctx, id)
}

func (s *Store) CreateWalletUser(ctx context.Context, walletAddr, displayName string) (*User, error) {
	id := "usr_" + uuid.NewString()[:12]
	walletAddr = strings.TrimSpace(walletAddr)
	placeholderEmail := strings.ToLower(id) + WalletPlaceholderDomain
	name := strings.TrimSpace(displayName)
	if name == "" {
		suffix := walletAddr
		if len(suffix) > 6 {
			suffix = suffix[len(suffix)-6:]
		}
		name = "Explorer " + suffix
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO users (id, email, display_name, password_hash, wallet_address, role, tier_id, status)
		VALUES (?, ?, ?, '', ?, 'user', 'free', 'active')
	`, id, placeholderEmail, name, walletAddr)
	if err != nil {
		return nil, err
	}
	return s.GetUserByID(ctx, id)
}

func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	row := s.db.QueryRowContext(ctx, `SELECT id, email, display_name, password_hash, wallet_address, role, tier_id, tier_expires_at, status, created_at, updated_at FROM users WHERE email = ?`, email)
	u, err := scanUser(row)
	return s.hydrateUser(ctx, u, err)
}

func (s *Store) GetUserByWallet(ctx context.Context, walletAddr string) (*User, error) {
	walletAddr = strings.TrimSpace(walletAddr)
	if walletAddr == "" {
		return nil, ErrNotFound
	}
	row := s.db.QueryRowContext(ctx, `SELECT id, email, display_name, password_hash, wallet_address, role, tier_id, tier_expires_at, status, created_at, updated_at FROM users WHERE wallet_address = ?`, walletAddr)
	u, err := scanUser(row)
	return s.hydrateUser(ctx, u, err)
}

func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	row := s.db.QueryRowContext(ctx, `SELECT id, email, display_name, password_hash, wallet_address, role, tier_id, tier_expires_at, status, created_at, updated_at FROM users WHERE id = ?`, id)
	u, err := scanUser(row)
	return s.hydrateUser(ctx, u, err)
}

func (s *Store) hydrateUser(ctx context.Context, u *User, err error) (*User, error) {
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	// Auto-downgrade expired paid tiers to free on read
	effectiveTierID := u.TierID
	if u.TierID != "free" && u.TierExpiresAt != nil && u.TierExpiresAt.Before(time.Now().UTC()) && u.Role != "super_admin" && u.Role != "admin" {
		effectiveTierID = "free"
	}
	tier, err := s.GetTier(ctx, effectiveTierID)
	if err == nil {
		u.Tier = tier
	}
	u.IsWalletOnly = isWalletOnlyAccount(u.Email, u.PasswordHash)
	return u, nil
}

func (s *Store) LinkEmailAccount(ctx context.Context, userID, email, displayName, passwordHash string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	_, err := s.db.ExecContext(ctx, `
		UPDATE users SET email = ?, display_name = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, email, strings.TrimSpace(displayName), passwordHash, userID)
	return err
}

func (s *Store) UpdateUserWallet(ctx context.Context, userID, walletAddr string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET wallet_address = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, strings.TrimSpace(walletAddr), userID)
	return err
}

func (s *Store) UpdateUserProfile(ctx context.Context, userID, displayName, walletAddr string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET display_name = ?, wallet_address = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, strings.TrimSpace(displayName), strings.TrimSpace(walletAddr), userID)
	return err
}

func (s *Store) UpdateUserTier(ctx context.Context, userID, tierID string, expiresAt *time.Time) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET tier_id = ?, tier_expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, tierID, expiresAt, userID)
	return err
}

func (s *Store) AdminUpdateUser(ctx context.Context, userID, role, tierID, status string, expiresAt *time.Time) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE users SET role = ?, tier_id = ?, status = ?, tier_expires_at = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, role, tierID, status, expiresAt, userID)
	return err
}

func (s *Store) ListUsers(ctx context.Context, search string) ([]User, error) {
	// Load tiers BEFORE opening user rows to avoid nested queries on single-connection SQLite.
	tiers, _ := s.ListTiers(ctx, false)
	tierMap := map[string]Tier{}
	for _, t := range tiers {
		tierMap[t.ID] = t
	}

	q := `SELECT id, email, display_name, password_hash, wallet_address, role, tier_id, tier_expires_at, status, created_at, updated_at FROM users`
	var args []any
	if strings.TrimSpace(search) != "" {
		like := "%" + strings.TrimSpace(search) + "%"
		q += ` WHERE email LIKE ? OR display_name LIKE ? OR wallet_address LIKE ?`
		args = append(args, like, like, like)
	}
	q += ` ORDER BY created_at DESC LIMIT 200`
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		if t, ok := tierMap[u.TierID]; ok {
			tc := t
			u.Tier = &tc
		}
		u.IsWalletOnly = isWalletOnlyAccount(u.Email, u.PasswordHash)
		out = append(out, *u)
	}
	return out, rows.Err()
}

// --- Helpers ---

type scanner interface {
	Scan(dest ...any) error
}

func scanTier(sc scanner) (Tier, error) {
	var t Tier
	var anchor, voice, priv, active int
	err := sc.Scan(&t.ID, &t.Name, &t.Description, &t.MaxAgents, &t.MaxMemories, &t.DailyMessages,
		&t.ClaudeModel, &anchor, &voice, &priv, &t.PriceCKBShannons, &t.PriceSUSDBase,
		&t.DurationDays, &active, &t.SortOrder, &t.UpdatedAt)
	t.AllowAnchor = anchor != 0
	t.AllowVoice = voice != 0
	t.AllowPrivacyScopes = priv != 0
	t.IsActive = active != 0
	return t, err
}

func scanUser(sc scanner) (*User, error) {
	var u User
	var exp sql.NullTime
	err := sc.Scan(&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &u.WalletAddress,
		&u.Role, &u.TierID, &exp, &u.Status, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	if exp.Valid {
		t := exp.Time
		u.TierExpiresAt = &t
	}
	return &u, nil
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func EncodeFloat32s(v []float32) []byte {
	if len(v) == 0 {
		return nil
	}
	buf := make([]byte, len(v)*4)
	for i, f := range v {
		binary.LittleEndian.PutUint32(buf[i*4:], math.Float32bits(f))
	}
	return buf
}

func DecodeFloat32s(b []byte) []float32 {
	if len(b) == 0 || len(b)%4 != 0 {
		return nil
	}
	out := make([]float32, len(b)/4)
	for i := range out {
		out[i] = math.Float32frombits(binary.LittleEndian.Uint32(b[i*4:]))
	}
	return out
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
