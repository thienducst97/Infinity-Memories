package store

import "time"

type Tier struct {
	ID                 string    `json:"id"`
	Name               string    `json:"name"`
	Description        string    `json:"description"`
	MaxAgents          int       `json:"max_agents"`
	MaxMemories        int       `json:"max_memories"`
	DailyMessages      int       `json:"daily_messages"`
	ClaudeModel        string    `json:"claude_model"`
	AllowAnchor        bool      `json:"allow_anchor"`
	AllowVoice         bool      `json:"allow_voice"`
	AllowPrivacyScopes bool      `json:"allow_privacy_scopes"`
	PriceCKBShannons   int64     `json:"price_ckb_shannons"`
	PriceSUSDBase      int64     `json:"price_susd_base"`
	DurationDays       int       `json:"duration_days"`
	IsActive           bool      `json:"is_active"`
	SortOrder          int       `json:"sort_order"`
	UpdatedAt          time.Time `json:"updated_at"`
}

type User struct {
	ID            string     `json:"id"`
	Email         string     `json:"email"`
	DisplayName   string     `json:"display_name"`
	PasswordHash  string     `json:"-"`
	WalletAddress string     `json:"wallet_address"`
	IsWalletOnly  bool       `json:"is_wallet_only"`
	Role          string     `json:"role"`
	TierID        string     `json:"tier_id"`
	TierExpiresAt *time.Time `json:"tier_expires_at,omitempty"`
	Status        string     `json:"status"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
	Tier          *Tier      `json:"tier,omitempty"`
}

type SoulDNA struct {
	PersonalityTraits []string `json:"personality_traits"`
	SpeechStyle       string   `json:"speech_style"`
	Catchphrases      []string `json:"catchphrases"`
	CoreValues        []string `json:"core_values"`
	Worldview         string   `json:"worldview"`
	Boundaries        string   `json:"boundaries"`
	FavoriteTopics    []string `json:"favorite_topics"`
	Language          string   `json:"language"`
	HumorLevel        int      `json:"humor_level"`   // 1-10
	WarmthLevel       int      `json:"warmth_level"`  // 1-10
	Formality         int      `json:"formality"`     // 1-10
	ResponsePace      string   `json:"response_pace"` // natural | fast
}

type Agent struct {
	ID                  string    `json:"id"`
	UserID              string    `json:"user_id"`
	Slug                string    `json:"slug"`
	FullName            string    `json:"full_name"`
	BirthYear           int       `json:"birth_year"`
	Tagline             string    `json:"tagline"`
	Bio                 string    `json:"bio"`
	SoulDNA             SoulDNA   `json:"soul_dna"`
	MemoryMap           string    `json:"memory_map"`
	VoiceID             string    `json:"voice_id"`
	VoiceName           string    `json:"voice_name"`
	AvatarHue           string    `json:"avatar_hue"`
	Visibility          string    `json:"visibility"`
	AccessCode          string    `json:"access_code,omitempty"`
	HasCode             bool      `json:"has_access_code"`
	AgentType           string    `json:"agent_type"`            // memory | expert
	Domain              string    `json:"domain"`                // expertise area if expert
	IsPaid              bool      `json:"is_paid"`               // paid consultation toggle
	PriceCKBShannons    int64     `json:"price_ckb_shannons"`    // price in CKB base units
	PriceSUSDBase       int64     `json:"price_susd_base"`       // price in SUSD base units
	AccessDurationDays  int       `json:"access_duration_days"`  // unlocked pass duration
	FreePreviewMessages int       `json:"free_preview_messages"` // free trial messages before paywall
	CreatorWallet       string    `json:"creator_wallet"`        // optional CKB address for direct atomic split
	PlatformFeeBps      int       `json:"platform_fee_bps"`      // e.g. 2000 = 20% platform / 80% creator
	MemoryCount         int       `json:"memory_count"`
	AnchorCount         int       `json:"anchor_count"`
	SubscriberCount     int       `json:"subscriber_count"`
	CreatedAt           time.Time `json:"created_at"`
	UpdatedAt           time.Time `json:"updated_at"`
}

type AgentAccessOrder struct {
	ID               string     `json:"id"`
	AgentID          string     `json:"agent_id"`
	AgentName        string     `json:"agent_name,omitempty"`
	AgentSlug        string     `json:"agent_slug,omitempty"`
	BuyerUserID      string     `json:"buyer_user_id"`
	BuyerEmail       string     `json:"buyer_email,omitempty"`
	CreatorUserID    string     `json:"creator_user_id"`
	CreatorEmail     string     `json:"creator_email,omitempty"`
	Asset            string     `json:"asset"`
	TotalAmountBase  int64      `json:"total_amount_base"`
	CreatorShareBase int64      `json:"creator_share_base"`
	PlatformFeeBase  int64      `json:"platform_fee_base"`
	FeeBps           int        `json:"fee_bps"`
	SplitMode        string     `json:"split_mode"` // onchain_split | platform_ledger
	CreatorWallet    string     `json:"creator_wallet"`
	TreasuryAddress  string     `json:"treasury_address"`
	SenderAddress    string     `json:"sender_address"`
	TxHash           string     `json:"tx_hash"`
	TxStatus         string     `json:"tx_status"`
	Status           string     `json:"status"`        // pending | confirming | confirmed | failed
	PayoutStatus     string     `json:"payout_status"` // direct_paid | unpaid | paid
	PayoutTxHash     string     `json:"payout_tx_hash"`
	ErrorMessage     string     `json:"error_message,omitempty"`
	CreatedAt        time.Time  `json:"created_at"`
	ExpiresAt        time.Time  `json:"expires_at"`
	ConfirmedAt      *time.Time `json:"confirmed_at,omitempty"`
}

type AgentPass struct {
	ID        string    `json:"id"`
	AgentID   string    `json:"agent_id"`
	UserID    string    `json:"user_id"`
	OrderID   string    `json:"order_id"`
	ExpiresAt time.Time `json:"expires_at"`
	CreatedAt time.Time `json:"created_at"`
}

type CreatorEarnings struct {
	TotalOrders         int                `json:"total_orders"`
	GrossCKBBase        int64              `json:"gross_ckb_shannons"`
	GrossSUSDBase       int64              `json:"gross_susd_base"`
	CreatorNetCKBBase   int64              `json:"creator_net_ckb_shannons"`
	CreatorNetSUSDBase  int64              `json:"creator_net_susd_base"`
	PlatformFeeCKBBase  int64              `json:"platform_fee_ckb_shannons"`
	PlatformFeeSUSDBase int64              `json:"platform_fee_susd_base"`
	PendingPayoutCKB    int64              `json:"pending_payout_ckb_shannons"`
	PendingPayoutSUSD   int64              `json:"pending_payout_susd_base"`
	DirectPaidCKB       int64              `json:"direct_paid_ckb_shannons"`
	DirectPaidSUSD      int64              `json:"direct_paid_susd_base"`
	RecentOrders        []AgentAccessOrder `json:"recent_orders"`
}

type Memory struct {
	ID             int64     `json:"id"`
	AgentID        string    `json:"agent_id"`
	Category       string    `json:"category"`
	Timeframe      string    `json:"timeframe"`
	Title          string    `json:"title"`
	Summary        string    `json:"summary"`
	RawContent     string    `json:"raw_content"`
	EmotionalTone  string    `json:"emotional_tone"`
	Importance     int       `json:"importance"`
	PrivacyScope   string    `json:"privacy_scope"`
	People         []string  `json:"people"`
	Tags           []string  `json:"tags"`
	Embedding      []float32 `json:"-"`
	EmbeddingModel string    `json:"embedding_model,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type Relationship struct {
	ID           string    `json:"id"`
	AgentID      string    `json:"agent_id"`
	PersonName   string    `json:"person_name"`
	RelationType string    `json:"relation_type"`
	AddressAs    string    `json:"address_as"`
	Notes        string    `json:"notes"`
	AccessScope  string    `json:"access_scope"`
	CreatedAt    time.Time `json:"created_at"`
}

type Session struct {
	ID              string    `json:"id"`
	AgentID         string    `json:"agent_id"`
	UserID          string    `json:"user_id"`
	VisitorName     string    `json:"visitor_name"`
	VisitorRelation string    `json:"visitor_relation"`
	AllowedScope    string    `json:"allowed_scope"`
	Summary         string    `json:"summary"`
	MessageCount    int       `json:"message_count"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type RecalledRef struct {
	MemoryID  int64   `json:"memory_id"`
	Title     string  `json:"title"`
	Timeframe string  `json:"timeframe"`
	Category  string  `json:"category"`
	Score     float64 `json:"score"`
}

type Message struct {
	ID               int64         `json:"id"`
	SessionID        string        `json:"session_id"`
	Role             string        `json:"role"`
	Content          string        `json:"content"`
	Mood             string        `json:"mood"`
	Recalled         []RecalledRef `json:"recalled"`
	InputTokens      int           `json:"input_tokens"`
	OutputTokens     int           `json:"output_tokens"`
	CacheReadTokens  int           `json:"cache_read_tokens"`
	CacheWriteTokens int           `json:"cache_write_tokens"`
	ModelUsed        string        `json:"model_used"`
	CreatedAt        time.Time     `json:"created_at"`
}

type PaymentOrder struct {
	ID              string     `json:"id"`
	UserID          string     `json:"user_id"`
	UserEmail       string     `json:"user_email,omitempty"`
	TargetTierID    string     `json:"target_tier_id"`
	Asset           string     `json:"asset"`
	AmountBase      int64      `json:"amount_base"`
	TreasuryAddress string     `json:"treasury_address"`
	SenderAddress   string     `json:"sender_address"`
	TxHash          string     `json:"tx_hash"`
	TxStatus        string     `json:"tx_status"`
	Status          string     `json:"status"`
	ErrorMessage    string     `json:"error_message,omitempty"`
	CreatedAt       time.Time  `json:"created_at"`
	ExpiresAt       time.Time  `json:"expires_at"`
	ConfirmedAt     *time.Time `json:"confirmed_at,omitempty"`
}

type MemoryAnchor struct {
	ID          string    `json:"id"`
	AgentID     string    `json:"agent_id"`
	UserID      string    `json:"user_id"`
	SHA256Hash  string    `json:"sha256_hash"`
	TxHash      string    `json:"tx_hash"`
	MemoryCount int       `json:"memory_count"`
	Status      string    `json:"status"`
	BundleJSON  string    `json:"bundle_json,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
}

type UsageEvent struct {
	ID               int64     `json:"id"`
	UserID           string    `json:"user_id"`
	AgentID          string    `json:"agent_id"`
	EventType        string    `json:"event_type"`
	Model            string    `json:"model"`
	InputTokens      int       `json:"input_tokens"`
	OutputTokens     int       `json:"output_tokens"`
	CacheReadTokens  int       `json:"cache_read_tokens"`
	CacheWriteTokens int       `json:"cache_write_tokens"`
	CreatedAt        time.Time `json:"created_at"`
}

type AuditLog struct {
	ID          int64     `json:"id"`
	ActorUserID string    `json:"actor_user_id"`
	Action      string    `json:"action"`
	TargetType  string    `json:"target_type"`
	TargetID    string    `json:"target_id"`
	DetailJSON  string    `json:"detail_json"`
	CreatedAt   time.Time `json:"created_at"`
}

type AdminStats struct {
	TotalUsers                    int            `json:"total_users"`
	TotalAgents                   int            `json:"total_agents"`
	TotalExpertAgents             int            `json:"total_expert_agents"`
	TotalMemories                 int            `json:"total_memories"`
	TotalMessages                 int            `json:"total_messages"`
	TotalAnchors                  int            `json:"total_anchors"`
	TotalAccessOrders             int            `json:"total_access_orders"`
	UsersByTier                   map[string]int `json:"users_by_tier"`
	ConfirmedCKBBase              int64          `json:"confirmed_ckb_shannons"`
	ConfirmedSUSDBase             int64          `json:"confirmed_susd_base"`
	MarketplacePlatformCKB        int64          `json:"marketplace_platform_ckb_shannons"`
	MarketplacePlatformSUSD       int64          `json:"marketplace_platform_susd_base"`
	MarketplaceCreatorPendingCKB  int64          `json:"marketplace_creator_pending_ckb_shannons"`
	MarketplaceCreatorPendingSUSD int64          `json:"marketplace_creator_pending_susd_base"`
	DefaultPlatformFeeBps         int            `json:"default_platform_fee_bps"`
	TotalInputTokens              int64          `json:"total_input_tokens"`
	TotalOutputTokens             int64          `json:"total_output_tokens"`
	TotalCacheRead                int64          `json:"total_cache_read_tokens"`
	TotalCacheWrite               int64          `json:"total_cache_write_tokens"`
	CacheHitRatePct               float64        `json:"cache_hit_rate_pct"`
}
