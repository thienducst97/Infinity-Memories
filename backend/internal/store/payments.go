package store

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"
)

// --- Payment Orders ---

func (s *Store) CreatePaymentOrder(ctx context.Context, o *PaymentOrder) (*PaymentOrder, error) {
	o.ID = "ord_" + uuid.NewString()[:12]
	if o.Status == "" {
		o.Status = "pending"
	}
	if o.ExpiresAt.IsZero() {
		o.ExpiresAt = time.Now().UTC().Add(30 * time.Minute)
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO payment_orders (
			id, user_id, target_tier_id, asset, amount_base, treasury_address, sender_address, status, expires_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, o.ID, o.UserID, o.TargetTierID, o.Asset, o.AmountBase, o.TreasuryAddress, o.SenderAddress, o.Status, o.ExpiresAt)
	if err != nil {
		return nil, err
	}
	return s.GetPaymentOrder(ctx, o.ID)
}

func (s *Store) GetPaymentOrder(ctx context.Context, id string) (*PaymentOrder, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT p.id, p.user_id, u.email, p.target_tier_id, p.asset, p.amount_base, p.treasury_address,
			p.sender_address, COALESCE(p.tx_hash, ''), p.tx_status, p.status, p.error_message,
			p.created_at, p.expires_at, p.confirmed_at
		FROM payment_orders p
		LEFT JOIN users u ON u.id = p.user_id
		WHERE p.id = ?`, id)
	o, err := scanPaymentOrder(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return o, err
}

func (s *Store) GetPaymentOrderByTxHash(ctx context.Context, txHash string) (*PaymentOrder, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT p.id, p.user_id, u.email, p.target_tier_id, p.asset, p.amount_base, p.treasury_address,
			p.sender_address, COALESCE(p.tx_hash, ''), p.tx_status, p.status, p.error_message,
			p.created_at, p.expires_at, p.confirmed_at
		FROM payment_orders p
		LEFT JOIN users u ON u.id = p.user_id
		WHERE p.tx_hash = ?`, txHash)
	o, err := scanPaymentOrder(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return o, err
}

func (s *Store) UpdatePaymentOrderTx(ctx context.Context, id, txHash, senderAddr, txStatus, status, errMsg string, confirmedAt *time.Time) error {
	var txVal any
	if txHash != "" {
		txVal = txHash
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE payment_orders SET
			tx_hash = COALESCE(?, tx_hash),
			sender_address = CASE WHEN ? != '' THEN ? ELSE sender_address END,
			tx_status = ?, status = ?, error_message = ?, confirmed_at = ?
		WHERE id = ?
	`, txVal, senderAddr, senderAddr, txStatus, status, errMsg, confirmedAt, id)
	return err
}

func (s *Store) ListPaymentOrders(ctx context.Context, userID string, limit int) ([]PaymentOrder, error) {
	if limit <= 0 {
		limit = 100
	}
	q := `SELECT p.id, p.user_id, COALESCE(u.email, ''), p.target_tier_id, p.asset, p.amount_base, p.treasury_address,
			p.sender_address, COALESCE(p.tx_hash, ''), p.tx_status, p.status, p.error_message,
			p.created_at, p.expires_at, p.confirmed_at
		FROM payment_orders p
		LEFT JOIN users u ON u.id = p.user_id`
	var args []any
	if userID != "" {
		q += ` WHERE p.user_id = ?`
		args = append(args, userID)
	}
	q += ` ORDER BY p.created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []PaymentOrder
	for rows.Next() {
		o, err := scanPaymentOrder(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *o)
	}
	return out, rows.Err()
}

func scanPaymentOrder(sc scanner) (*PaymentOrder, error) {
	var o PaymentOrder
	var conf sql.NullTime
	err := sc.Scan(
		&o.ID, &o.UserID, &o.UserEmail, &o.TargetTierID, &o.Asset, &o.AmountBase,
		&o.TreasuryAddress, &o.SenderAddress, &o.TxHash, &o.TxStatus, &o.Status,
		&o.ErrorMessage, &o.CreatedAt, &o.ExpiresAt, &conf,
	)
	if err != nil {
		return nil, err
	}
	if conf.Valid {
		t := conf.Time
		o.ConfirmedAt = &t
	}
	return &o, nil
}

// --- Memory Anchors (CKB L1) ---

func (s *Store) CreateMemoryAnchor(ctx context.Context, a *MemoryAnchor) (*MemoryAnchor, error) {
	a.ID = "anc_" + uuid.NewString()[:12]
	if a.Status == "" {
		a.Status = "committed"
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO memory_anchors (id, agent_id, user_id, sha256_hash, tx_hash, memory_count, status, bundle_json)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, a.ID, a.AgentID, a.UserID, a.SHA256Hash, a.TxHash, a.MemoryCount, a.Status, a.BundleJSON)
	if err != nil {
		return nil, err
	}
	a.CreatedAt = time.Now().UTC()
	return a, nil
}

func (s *Store) ListMemoryAnchors(ctx context.Context, agentID string) ([]MemoryAnchor, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, agent_id, user_id, sha256_hash, tx_hash, memory_count, status, bundle_json, created_at
		FROM memory_anchors WHERE agent_id = ? ORDER BY created_at DESC`, agentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []MemoryAnchor
	for rows.Next() {
		var a MemoryAnchor
		if err := rows.Scan(&a.ID, &a.AgentID, &a.UserID, &a.SHA256Hash, &a.TxHash, &a.MemoryCount, &a.Status, &a.BundleJSON, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// --- Usage Events & Audit Logs ---

func (s *Store) RecordUsage(ctx context.Context, e UsageEvent) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO usage_events (user_id, agent_id, event_type, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, e.UserID, e.AgentID, e.EventType, e.Model, e.InputTokens, e.OutputTokens, e.CacheReadTokens, e.CacheWriteTokens)
	return err
}

func (s *Store) CountUserDailyMessages(ctx context.Context, userID string) (int, error) {
	var c int
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM usage_events
		WHERE user_id = ? AND event_type = 'chat' AND created_at >= date('now', 'start of day')
	`, userID).Scan(&c)
	return c, err
}

func (s *Store) AddAuditLog(ctx context.Context, actorID, action, targetType, targetID string, detail any) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail_json)
		VALUES (?, ?, ?, ?, ?)
	`, actorID, action, targetType, targetID, mustJSON(detail))
	return err
}

func (s *Store) ListAuditLogs(ctx context.Context, limit int) ([]AuditLog, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, actor_user_id, action, target_type, target_id, detail_json, created_at
		FROM audit_logs ORDER BY id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AuditLog
	for rows.Next() {
		var l AuditLog
		if err := rows.Scan(&l.ID, &l.ActorUserID, &l.Action, &l.TargetType, &l.TargetID, &l.DetailJSON, &l.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

func (s *Store) GetAdminStats(ctx context.Context) (*AdminStats, error) {
	st := &AdminStats{UsersByTier: map[string]int{}}
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM users`).Scan(&st.TotalUsers)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM agents`).Scan(&st.TotalAgents)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM agents WHERE agent_type = 'expert'`).Scan(&st.TotalExpertAgents)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM memories`).Scan(&st.TotalMemories)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM messages`).Scan(&st.TotalMessages)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM memory_anchors`).Scan(&st.TotalAnchors)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM agent_access_orders WHERE status = 'confirmed'`).Scan(&st.TotalAccessOrders)

	rows, err := s.db.QueryContext(ctx, `SELECT tier_id, COUNT(*) FROM users GROUP BY tier_id`)
	if err == nil {
		for rows.Next() {
			var tid string
			var cnt int
			if rows.Scan(&tid, &cnt) == nil {
				st.UsersByTier[tid] = cnt
			}
		}
		_ = rows.Close()
	}

	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_base), 0) FROM payment_orders WHERE status='confirmed' AND asset='CKB'`).Scan(&st.ConfirmedCKBBase)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_base), 0) FROM payment_orders WHERE status='confirmed' AND asset='SUSD'`).Scan(&st.ConfirmedSUSDBase)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(platform_fee_base), 0) FROM agent_access_orders WHERE status='confirmed' AND asset='CKB'`).Scan(&st.MarketplacePlatformCKB)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(platform_fee_base), 0) FROM agent_access_orders WHERE status='confirmed' AND asset='SUSD'`).Scan(&st.MarketplacePlatformSUSD)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(creator_share_base), 0) FROM agent_access_orders WHERE status='confirmed' AND asset='CKB' AND payout_status='unpaid'`).Scan(&st.MarketplaceCreatorPendingCKB)
	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(creator_share_base), 0) FROM agent_access_orders WHERE status='confirmed' AND asset='SUSD' AND payout_status='unpaid'`).Scan(&st.MarketplaceCreatorPendingSUSD)
	st.DefaultPlatformFeeBps = s.GetDefaultPlatformFeeBps(ctx)

	_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(input_tokens), 0), COALESCE(SUM(output_tokens), 0), COALESCE(SUM(cache_read_tokens), 0), COALESCE(SUM(cache_write_tokens), 0) FROM usage_events`).
		Scan(&st.TotalInputTokens, &st.TotalOutputTokens, &st.TotalCacheRead, &st.TotalCacheWrite)

	totalIn := st.TotalInputTokens + st.TotalCacheRead + st.TotalCacheWrite
	if totalIn > 0 {
		st.CacheHitRatePct = float64(st.TotalCacheRead) * 100.0 / float64(totalIn)
	}
	return st, nil
}
