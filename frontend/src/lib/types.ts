export interface Tier {
  id: string;
  name: string;
  description: string;
  max_agents: number;
  max_memories: number;
  daily_messages: number;
  claude_model: string;
  allow_anchor: boolean;
  allow_voice: boolean;
  allow_privacy_scopes: boolean;
  price_ckb_shannons: number;
  price_susd_base: number;
  duration_days: number;
  is_active: boolean;
  sort_order: number;
}

export interface User {
  id: string;
  email: string;
  display_name: string;
  wallet_address: string;
  is_wallet_only?: boolean;
  role: "user" | "moderator" | "admin" | "super_admin";
  tier_id: string;
  tier_expires_at?: string;
  status: "active" | "suspended";
  created_at: string;
  tier?: Tier;
}

export interface UsageCounters {
  agents_used: number;
  memories_used: number;
  daily_messages_used: number;
}

export interface SoulDNA {
  personality_traits: string[];
  speech_style: string;
  catchphrases: string[];
  core_values: string[];
  worldview: string;
  boundaries: string;
  favorite_topics: string[];
  language: string;
  humor_level: number;
  warmth_level: number;
  formality: number;
  response_pace: string;
}

export interface Agent {
  id: string;
  user_id: string;
  slug: string;
  full_name: string;
  birth_year: number;
  tagline: string;
  bio: string;
  soul_dna: SoulDNA;
  memory_map: string;
  voice_id: string;
  voice_name: string;
  avatar_hue: string;
  visibility: "private" | "unlisted" | "public";
  access_code?: string;
  has_access_code: boolean;
  agent_type: "memory" | "expert";
  domain: string;
  is_paid: boolean;
  price_ckb_shannons: number;
  price_susd_base: number;
  access_duration_days: number;
  free_preview_messages: number;
  creator_wallet: string;
  platform_fee_bps: number;
  memory_count: number;
  anchor_count: number;
  subscriber_count: number;
  created_at: string;
  updated_at: string;
}

export interface AgentPass {
  id: string;
  agent_id: string;
  user_id: string;
  order_id: string;
  expires_at: string;
  created_at: string;
}

export interface AgentAccessStatus {
  agent_id: string;
  agent_type: "memory" | "expert";
  domain: string;
  is_paid: boolean;
  has_access: boolean;
  is_owner: boolean;
  requires_login: boolean;
  pass?: AgentPass;
  free_preview_messages: number;
  preview_used: number;
  preview_remaining: number;
  price_ckb_shannons: number;
  price_susd_base: number;
  access_duration_days: number;
  platform_fee_bps: number;
  creator_share_bps: number;
  creator_wallet: string;
  treasury_address: string;
  supports_onchain_split_ckb: boolean;
  supports_onchain_split_susd: boolean;
}

export interface AgentAccessOrder {
  id: string;
  agent_id: string;
  agent_name?: string;
  agent_slug?: string;
  buyer_user_id: string;
  buyer_email?: string;
  creator_user_id: string;
  creator_email?: string;
  asset: "CKB" | "SUSD";
  total_amount_base: number;
  creator_share_base: number;
  platform_fee_base: number;
  fee_bps: number;
  split_mode: "onchain_split" | "platform_ledger";
  creator_wallet: string;
  treasury_address: string;
  sender_address: string;
  tx_hash: string;
  tx_status: string;
  status: "pending" | "confirming" | "confirmed" | "failed";
  payout_status: "direct_paid" | "unpaid" | "paid";
  payout_tx_hash: string;
  error_message?: string;
  created_at: string;
  expires_at: string;
  confirmed_at?: string;
}

export interface CreatorEarnings {
  total_orders: number;
  gross_ckb_shannons: number;
  gross_susd_base: number;
  creator_net_ckb_shannons: number;
  creator_net_susd_base: number;
  platform_fee_ckb_shannons: number;
  platform_fee_susd_base: number;
  pending_payout_ckb_shannons: number;
  pending_payout_susd_base: number;
  direct_paid_ckb_shannons: number;
  direct_paid_susd_base: number;
  recent_orders: AgentAccessOrder[];
}

export interface Memory {
  id: number;
  agent_id: string;
  category: string;
  timeframe: string;
  title: string;
  summary: string;
  raw_content: string;
  emotional_tone: string;
  importance: number;
  privacy_scope: "public" | "friends" | "family" | "private";
  people: string[];
  tags: string[];
  embedding_model?: string;
  created_at: string;
}

export interface Relationship {
  id: string;
  agent_id: string;
  person_name: string;
  relation_type: string;
  address_as: string;
  notes: string;
  access_scope: "public" | "friends" | "family";
  created_at: string;
}

export interface Session {
  id: string;
  agent_id: string;
  visitor_name: string;
  visitor_relation: string;
  allowed_scope: string;
  summary: string;
  message_count: number;
  created_at: string;
}

export interface RecalledRef {
  memory_id: number;
  title: string;
  timeframe: string;
  category: string;
  score: number;
}

export interface ChatMessage {
  id: number;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  mood: string;
  recalled: RecalledRef[];
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  model_used: string;
  created_at: string;
}

export interface PaymentOrder {
  id: string;
  user_id: string;
  user_email?: string;
  target_tier_id: string;
  asset: "CKB" | "SUSD";
  amount_base: number;
  treasury_address: string;
  sender_address: string;
  tx_hash: string;
  tx_status: string;
  status: "pending" | "confirming" | "confirmed" | "failed" | "expired";
  error_message?: string;
  created_at: string;
  expires_at: string;
  confirmed_at?: string;
}

export interface MemoryAnchor {
  id: string;
  agent_id: string;
  sha256_hash: string;
  tx_hash: string;
  memory_count: number;
  status: string;
  bundle_json?: string;
  created_at: string;
}

export interface HealthInfo {
  status: string;
  claude_enabled: boolean;
  voyage_enabled: boolean;
  elevenlabs_enabled: boolean;
  anchor_enabled: boolean;
  anchor_address: string;
  ckb_rpc: string;
  ckb_explorer_tx: string;
  treasury_address: string;
  susd_faucet: string;
  ckb_faucet: string;
  default_platform_fee_bps?: number;
}

export interface AdminStats {
  total_users: number;
  total_agents: number;
  total_expert_agents: number;
  total_memories: number;
  total_messages: number;
  total_anchors: number;
  total_access_orders: number;
  users_by_tier: Record<string, number>;
  confirmed_ckb_shannons: number;
  confirmed_susd_base: number;
  marketplace_platform_ckb_shannons: number;
  marketplace_platform_susd_base: number;
  marketplace_creator_pending_ckb_shannons: number;
  marketplace_creator_pending_susd_base: number;
  default_platform_fee_bps: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_cache_read_tokens: number;
  total_cache_write_tokens: number;
  cache_hit_rate_pct: number;
}

export interface AIModelOption {
  id: string;
  label: string;
  description: string;
  price?: string;
}

export interface AISettingsValues {
  default_model: string;
  fast_model: string;
  chat_effort: string;
  embedding_model: string;
}

export interface AISettings {
  settings: AISettingsValues;
  env_defaults: AISettingsValues;
  catalog: {
    claude_models: AIModelOption[];
    efforts: AIModelOption[];
    embedding_models: AIModelOption[];
  };
  status: {
    claude_enabled: boolean;
    voyage_enabled: boolean;
    memories_pending_embedding: number;
    reindex_running: boolean;
  };
}
