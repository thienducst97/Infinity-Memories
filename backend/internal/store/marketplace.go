package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
)

// --- Expert Agent Marketplace Access Orders & Passes ---

const accessOrderSelectSQL = `
SELECT o.id, o.agent_id, COALESCE(a.full_name, ''), COALESCE(a.slug, ''),
	o.buyer_user_id, COALESCE(bu.email, ''), o.creator_user_id, COALESCE(cu.email, ''),
	o.asset, o.total_amount_base, o.creator_share_base, o.platform_fee_base,
	o.fee_bps, o.split_mode, o.creator_wallet, o.treasury_address,
	o.sender_address, COALESCE(o.tx_hash, ''), o.tx_status, o.status,
	o.payout_status, o.payout_tx_hash, o.error_message,
	o.created_at, o.expires_at, o.confirmed_at
FROM agent_access_orders o
LEFT JOIN agents a ON a.id = o.agent_id
LEFT JOIN users bu ON bu.id = o.buyer_user_id
LEFT JOIN users cu ON cu.id = o.creator_user_id`

func scanAccessOrder(sc scanner) (*AgentAccessOrder, error) {
	var o AgentAccessOrder
	var conf sql.NullTime
	err := sc.Scan(
		&o.ID, &o.AgentID, &o.AgentName, &o.AgentSlug,
		&o.BuyerUserID, &o.BuyerEmail, &o.CreatorUserID, &o.CreatorEmail,
		&o.Asset, &o.TotalAmountBase, &o.CreatorShareBase, &o.PlatformFeeBase,
		&o.FeeBps, &o.SplitMode, &o.CreatorWallet, &o.TreasuryAddress,
		&o.SenderAddress, &o.TxHash, &o.TxStatus, &o.Status,
		&o.PayoutStatus, &o.PayoutTxHash, &o.ErrorMessage,
		&o.CreatedAt, &o.ExpiresAt, &conf,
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

func (s *Store) CreateAgentAccessOrder(ctx context.Context, o *AgentAccessOrder) (*AgentAccessOrder, error) {
	o.ID = "axo_" + uuid.NewString()[:12]
	if o.Status == "" {
		o.Status = "pending"
	}
	if o.SplitMode == "" {
		o.SplitMode = "platform_ledger"
	}
	if o.PayoutStatus == "" {
		if o.SplitMode == "onchain_split" {
			o.PayoutStatus = "direct_paid"
		} else {
			o.PayoutStatus = "unpaid"
		}
	}
	if o.ExpiresAt.IsZero() {
		o.ExpiresAt = time.Now().UTC().Add(30 * time.Minute)
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO agent_access_orders (
			id, agent_id, buyer_user_id, creator_user_id, asset,
			total_amount_base, creator_share_base, platform_fee_base, fee_bps,
			split_mode, creator_wallet, treasury_address, sender_address,
			status, payout_status, expires_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, o.ID, o.AgentID, o.BuyerUserID, o.CreatorUserID, o.Asset,
		o.TotalAmountBase, o.CreatorShareBase, o.PlatformFeeBase, o.FeeBps,
		o.SplitMode, strings.TrimSpace(o.CreatorWallet), o.TreasuryAddress, strings.TrimSpace(o.SenderAddress),
		o.Status, o.PayoutStatus, o.ExpiresAt)
	if err != nil {
		return nil, err
	}
	return s.GetAgentAccessOrder(ctx, o.ID)
}

func (s *Store) GetAgentAccessOrder(ctx context.Context, id string) (*AgentAccessOrder, error) {
	row := s.db.QueryRowContext(ctx, accessOrderSelectSQL+` WHERE o.id = ?`, id)
	o, err := scanAccessOrder(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return o, err
}

func (s *Store) GetAgentAccessOrderByTxHash(ctx context.Context, txHash string) (*AgentAccessOrder, error) {
	row := s.db.QueryRowContext(ctx, accessOrderSelectSQL+` WHERE o.tx_hash = ?`, txHash)
	o, err := scanAccessOrder(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return o, err
}

func (s *Store) UpdateAgentAccessOrderTx(ctx context.Context, id, txHash, senderAddr, txStatus, status, payoutStatus, errMsg string, confirmedAt *time.Time) error {
	var txVal any
	if txHash != "" {
		txVal = txHash
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE agent_access_orders SET
			tx_hash = COALESCE(?, tx_hash),
			sender_address = CASE WHEN ? != '' THEN ? ELSE sender_address END,
			tx_status = ?,
			status = ?,
			payout_status = CASE WHEN ? != '' THEN ? ELSE payout_status END,
			error_message = ?,
			confirmed_at = ?
		WHERE id = ?
	`, txVal, senderAddr, senderAddr, txStatus, status, payoutStatus, payoutStatus, errMsg, confirmedAt, id)
	return err
}

func (s *Store) MarkAccessOrderPayoutPaid(ctx context.Context, id, payoutTxHash string) error {
	res, err := s.db.ExecContext(ctx, `
		UPDATE agent_access_orders
		SET payout_status = 'paid', payout_tx_hash = ?
		WHERE id = ? AND status = 'confirmed'
	`, strings.TrimSpace(payoutTxHash), id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) ListMarketplaceOrders(ctx context.Context, creatorUserID, buyerUserID string, limit int) ([]AgentAccessOrder, error) {
	if limit <= 0 {
		limit = 100
	}
	q := accessOrderSelectSQL
	var clauses []string
	var args []any
	if creatorUserID != "" {
		clauses = append(clauses, `o.creator_user_id = ?`)
		args = append(args, creatorUserID)
	}
	if buyerUserID != "" {
		clauses = append(clauses, `o.buyer_user_id = ?`)
		args = append(args, buyerUserID)
	}
	if len(clauses) > 0 {
		q += ` WHERE ` + strings.Join(clauses, ` AND `)
	}
	q += ` ORDER BY o.created_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AgentAccessOrder
	for rows.Next() {
		o, err := scanAccessOrder(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *o)
	}
	return out, rows.Err()
}

// GrantAgentPass inserts or extends an unlocked consultation pass for a buyer on an agent.
func (s *Store) GrantAgentPass(ctx context.Context, agentID, userID, orderID string, durationDays int) (*AgentPass, error) {
	if durationDays <= 0 {
		durationDays = 30
	}
	base := time.Now().UTC()
	if existing, err := s.GetActiveAgentPass(ctx, agentID, userID); err == nil && existing != nil && existing.ExpiresAt.After(base) {
		base = existing.ExpiresAt
	}
	exp := base.Add(time.Duration(durationDays) * 24 * time.Hour)
	p := &AgentPass{
		ID:        "pas_" + uuid.NewString()[:12],
		AgentID:   agentID,
		UserID:    userID,
		OrderID:   orderID,
		ExpiresAt: exp,
		CreatedAt: time.Now().UTC(),
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO agent_passes (id, agent_id, user_id, order_id, expires_at)
		VALUES (?, ?, ?, ?, ?)
	`, p.ID, p.AgentID, p.UserID, p.OrderID, p.ExpiresAt)
	if err != nil {
		return nil, err
	}
	return p, nil
}

func (s *Store) GetActiveAgentPass(ctx context.Context, agentID, userID string) (*AgentPass, error) {
	var p AgentPass
	err := s.db.QueryRowContext(ctx, `
		SELECT id, agent_id, user_id, order_id, expires_at, created_at
		FROM agent_passes
		WHERE agent_id = ? AND user_id = ? AND expires_at > CURRENT_TIMESTAMP
		ORDER BY expires_at DESC LIMIT 1
	`, agentID, userID).Scan(&p.ID, &p.AgentID, &p.UserID, &p.OrderID, &p.ExpiresAt, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (s *Store) ListUserAgentPasses(ctx context.Context, userID string) ([]AgentPass, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, agent_id, user_id, order_id, expires_at, created_at
		FROM agent_passes
		WHERE user_id = ? AND expires_at > CURRENT_TIMESTAMP
		ORDER BY expires_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AgentPass
	for rows.Next() {
		var p AgentPass
		if err := rows.Scan(&p.ID, &p.AgentID, &p.UserID, &p.OrderID, &p.ExpiresAt, &p.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) GetCreatorEarnings(ctx context.Context, creatorUserID string) (*CreatorEarnings, error) {
	e := &CreatorEarnings{RecentOrders: []AgentAccessOrder{}}
	_ = s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM agent_access_orders
		WHERE creator_user_id = ? AND status = 'confirmed'
	`, creatorUserID).Scan(&e.TotalOrders)

	_ = s.db.QueryRowContext(ctx, `
		SELECT
			COALESCE(SUM(CASE WHEN asset = 'CKB' THEN total_amount_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'SUSD' THEN total_amount_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'CKB' THEN creator_share_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'SUSD' THEN creator_share_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'CKB' THEN platform_fee_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'SUSD' THEN platform_fee_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'CKB' AND payout_status = 'unpaid' THEN creator_share_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'SUSD' AND payout_status = 'unpaid' THEN creator_share_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'CKB' AND payout_status IN ('direct_paid', 'paid') THEN creator_share_base ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN asset = 'SUSD' AND payout_status IN ('direct_paid', 'paid') THEN creator_share_base ELSE 0 END), 0)
		FROM agent_access_orders
		WHERE creator_user_id = ? AND status = 'confirmed'
	`, creatorUserID).Scan(
		&e.GrossCKBBase, &e.GrossSUSDBase,
		&e.CreatorNetCKBBase, &e.CreatorNetSUSDBase,
		&e.PlatformFeeCKBBase, &e.PlatformFeeSUSDBase,
		&e.PendingPayoutCKB, &e.PendingPayoutSUSD,
		&e.DirectPaidCKB, &e.DirectPaidSUSD,
	)

	recent, err := s.ListMarketplaceOrders(ctx, creatorUserID, "", 30)
	if err == nil && recent != nil {
		e.RecentOrders = recent
	}
	return e, nil
}
