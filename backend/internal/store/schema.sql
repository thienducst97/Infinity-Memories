PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS tiers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    max_agents INTEGER NOT NULL DEFAULT 1,
    max_memories INTEGER NOT NULL DEFAULT 50,
    daily_messages INTEGER NOT NULL DEFAULT 30,
    claude_model TEXT NOT NULL DEFAULT 'claude-haiku-5-5',
    allow_anchor INTEGER NOT NULL DEFAULT 0,
    allow_voice INTEGER NOT NULL DEFAULT 0,
    allow_privacy_scopes INTEGER NOT NULL DEFAULT 0,
    price_ckb_shannons INTEGER NOT NULL DEFAULT 0,
    price_susd_base INTEGER NOT NULL DEFAULT 0,
    duration_days INTEGER NOT NULL DEFAULT 30,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    wallet_address TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'user',
    tier_id TEXT NOT NULL DEFAULT 'free' REFERENCES tiers(id),
    tier_expires_at DATETIME,
    status TEXT NOT NULL DEFAULT 'active',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slug TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    birth_year INTEGER NOT NULL DEFAULT 0,
    tagline TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    soul_dna_json TEXT NOT NULL DEFAULT '{}',
    memory_map TEXT NOT NULL DEFAULT '',
    voice_id TEXT NOT NULL DEFAULT '',
    voice_name TEXT NOT NULL DEFAULT '',
    avatar_hue TEXT NOT NULL DEFAULT 'cyan',
    visibility TEXT NOT NULL DEFAULT 'private',
    access_code TEXT NOT NULL DEFAULT '',
    agent_type TEXT NOT NULL DEFAULT 'memory',
    domain TEXT NOT NULL DEFAULT '',
    is_paid INTEGER NOT NULL DEFAULT 0,
    price_ckb_shannons INTEGER NOT NULL DEFAULT 0,
    price_susd_base INTEGER NOT NULL DEFAULT 0,
    access_duration_days INTEGER NOT NULL DEFAULT 30,
    free_preview_messages INTEGER NOT NULL DEFAULT 2,
    creator_wallet TEXT NOT NULL DEFAULT '',
    platform_fee_bps INTEGER NOT NULL DEFAULT 2000,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agents_user_id ON agents(user_id);

CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'anecdote',
    timeframe TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    raw_content TEXT NOT NULL,
    emotional_tone TEXT NOT NULL DEFAULT 'calm',
    importance INTEGER NOT NULL DEFAULT 5,
    privacy_scope TEXT NOT NULL DEFAULT 'public',
    people_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    embedding BLOB,
    embedding_model TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_memories_agent_id ON memories(agent_id);
CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(agent_id, privacy_scope);

CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
    title,
    summary,
    raw_content,
    people_json,
    timeframe,
    category,
    content='memories',
    content_rowid='id',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, title, summary, raw_content, people_json, timeframe, category)
    VALUES (new.id, new.title, new.summary, new.raw_content, new.people_json, new.timeframe, new.category);
END;

CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, summary, raw_content, people_json, timeframe, category)
    VALUES ('delete', old.id, old.title, old.summary, old.raw_content, old.people_json, old.timeframe, old.category);
END;

CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, summary, raw_content, people_json, timeframe, category)
    VALUES ('delete', old.id, old.title, old.summary, old.raw_content, old.people_json, old.timeframe, old.category);
    INSERT INTO memories_fts(rowid, title, summary, raw_content, people_json, timeframe, category)
    VALUES (new.id, new.title, new.summary, new.raw_content, new.people_json, new.timeframe, new.category);
END;

CREATE TABLE IF NOT EXISTS relationships (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    person_name TEXT NOT NULL,
    relation_type TEXT NOT NULL DEFAULT 'friend',
    address_as TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    access_scope TEXT NOT NULL DEFAULT 'friends',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_relationships_agent ON relationships(agent_id);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL DEFAULT '',
    visitor_name TEXT NOT NULL DEFAULT 'Khách',
    visitor_relation TEXT NOT NULL DEFAULT 'public',
    allowed_scope TEXT NOT NULL DEFAULT 'public',
    summary TEXT NOT NULL DEFAULT '',
    message_count INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sessions_agent ON sessions(agent_id);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    mood TEXT NOT NULL DEFAULT 'calm',
    recalled_json TEXT NOT NULL DEFAULT '[]',
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    model_used TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);

CREATE TABLE IF NOT EXISTS payment_orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_tier_id TEXT NOT NULL REFERENCES tiers(id),
    asset TEXT NOT NULL,
    amount_base INTEGER NOT NULL,
    treasury_address TEXT NOT NULL,
    sender_address TEXT NOT NULL DEFAULT '',
    tx_hash TEXT UNIQUE,
    tx_status TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    error_message TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    confirmed_at DATETIME
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id);

CREATE TABLE IF NOT EXISTS memory_anchors (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sha256_hash TEXT NOT NULL,
    tx_hash TEXT NOT NULL UNIQUE,
    memory_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'committed',
    bundle_json TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_memory_anchors_agent ON memory_anchors(agent_id);

CREATE TABLE IF NOT EXISTS usage_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL DEFAULT '',
    agent_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_usage_events_user_date ON usage_events(user_id, event_type, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS agent_access_orders (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    buyer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    creator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    asset TEXT NOT NULL,
    total_amount_base INTEGER NOT NULL,
    creator_share_base INTEGER NOT NULL,
    platform_fee_base INTEGER NOT NULL,
    fee_bps INTEGER NOT NULL DEFAULT 2000,
    split_mode TEXT NOT NULL DEFAULT 'platform_ledger',
    creator_wallet TEXT NOT NULL DEFAULT '',
    treasury_address TEXT NOT NULL,
    sender_address TEXT NOT NULL DEFAULT '',
    tx_hash TEXT UNIQUE,
    tx_status TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    payout_status TEXT NOT NULL DEFAULT 'unpaid',
    payout_tx_hash TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    confirmed_at DATETIME
);

CREATE INDEX IF NOT EXISTS idx_agent_access_orders_buyer ON agent_access_orders(buyer_user_id);
CREATE INDEX IF NOT EXISTS idx_agent_access_orders_creator ON agent_access_orders(creator_user_id);

CREATE TABLE IF NOT EXISTS agent_passes (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    order_id TEXT NOT NULL DEFAULT '',
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agent_passes_lookup ON agent_passes(agent_id, user_id, expires_at);
