import type {
  AdminStats,
  AISettings,
  AISettingsValues,
  Agent,
  AgentAccessOrder,
  AgentAccessStatus,
  AgentPass,
  ChatMessage,
  CreatorEarnings,
  HealthInfo,
  Memory,
  MemoryAnchor,
  PaymentOrder,
  RecalledRef,
  Relationship,
  Session,
  Tier,
  UsageCounters,
  User,
} from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  health: () => req<HealthInfo>("/api/health"),
  tiers: () => req<{ tiers: Tier[] }>("/api/tiers"),
  explore: (type?: "" | "memory" | "expert") =>
    req<{ agents: Agent[] }>(type ? `/api/explore?type=${encodeURIComponent(type)}` : "/api/explore"),
  publicAgent: (slug: string) =>
    req<{ agent: Agent; is_owner: boolean; anchors: MemoryAnchor[] }>(`/api/p/${encodeURIComponent(slug)}`),

  // Auth
  register: (body: { email: string; display_name: string; password: string }) =>
    req<{ user: User; token: string }>("/api/auth/register", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    req<{ user: User; token: string }>("/api/auth/login", { method: "POST", body: JSON.stringify(body) }),
  walletLogin: (body: { wallet_address: string; display_name?: string }) =>
    req<{ user: User; token: string; is_new: boolean }>("/api/auth/wallet", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  linkAccount: (body: { email: string; display_name: string; password: string }) =>
    req<{ user: User; token: string }>("/api/auth/link-account", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  logout: () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  me: () => req<{ user: User; usage: UsageCounters }>("/api/auth/me"),
  updateProfile: (body: { display_name: string; wallet_address: string }) =>
    req<{ user: User }>("/api/auth/profile", { method: "PUT", body: JSON.stringify(body) }),

  // Agents
  myAgents: () => req<{ agents: Agent[] }>("/api/agents"),
  createAgent: (body: Partial<Agent>) =>
    req<{ agent: Agent }>("/api/agents", { method: "POST", body: JSON.stringify(body) }),
  getAgent: (id: string) => req<{ agent: Agent }>(`/api/agents/${id}`),
  updateAgent: (id: string, body: Partial<Agent>) =>
    req<{ agent: Agent }>(`/api/agents/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteAgent: (id: string) => req<{ deleted: boolean }>(`/api/agents/${id}`, { method: "DELETE" }),
  interviewQuestion: (id: string, chapter: string) =>
    req<{ question: string; chapter: string }>(`/api/agents/${id}/interview/question`, {
      method: "POST",
      body: JSON.stringify({ chapter }),
    }),
  exportAgent: (id: string) => req<any>(`/api/agents/${id}/export`),

  // Memories & Relationships
  listMemories: (agentId: string) => req<{ memories: Memory[] }>(`/api/agents/${agentId}/memories`),
  createMemory: (agentId: string, body: Partial<Memory>) =>
    req<{ memory: Memory }>(`/api/agents/${agentId}/memories`, { method: "POST", body: JSON.stringify(body) }),
  updateMemory: (agentId: string, memId: number, body: Partial<Memory>) =>
    req<{ memory: Memory }>(`/api/agents/${agentId}/memories/${memId}`, { method: "PUT", body: JSON.stringify(body) }),
  bulkMemories: (agentId: string, body: { text: string; privacy_scope: string; category: string }) =>
    req<{ created: number; memories: Memory[] }>(`/api/agents/${agentId}/memories/bulk`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteMemory: (agentId: string, memId: number) =>
    req<{ deleted: boolean }>(`/api/agents/${agentId}/memories/${memId}`, { method: "DELETE" }),

  listRelationships: (agentId: string) => req<{ relationships: Relationship[] }>(`/api/agents/${agentId}/relationships`),
  createRelationship: (agentId: string, body: Partial<Relationship>) =>
    req<{ relationship: Relationship }>(`/api/agents/${agentId}/relationships`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteRelationship: (agentId: string, relId: string) =>
    req<{ deleted: boolean }>(`/api/agents/${agentId}/relationships/${relId}`, { method: "DELETE" }),

  // Sessions & Chat
  createSession: (
    agentId: string,
    body: { visitor_name: string; visitor_relation: string; requested_scope: string; access_code?: string }
  ) => req<{ session: Session }>(`/api/agents/${agentId}/sessions`, { method: "POST", body: JSON.stringify(body) }),
  listMessages: (sessionId: string) => req<{ messages: ChatMessage[] }>(`/api/sessions/${sessionId}/messages`),

  // Voice
  voiceStatus: () => req<{ elevenlabs_enabled: boolean; fallback: string; voices?: { voice_id: string; name: string }[] }>("/api/voice/status"),
  cloneVoice: (agentId: string, form: FormData) =>
    req<{ voice_id: string; voice_name: string }>(`/api/agents/${agentId}/voice/clone`, { method: "POST", body: form }),

  // Payments & Anchors
  myPayments: () => req<{ orders: PaymentOrder[] }>("/api/payments/orders"),
  createPaymentOrder: (body: { target_tier_id: string; asset: "CKB" | "SUSD"; sender_address?: string }) =>
    req<{ order: PaymentOrder; explorer_tx_prefix: string }>("/api/payments/orders", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  verifyPaymentOrder: (orderId: string, body: { tx_hash: string; sender_address?: string }) =>
    req<{
      order: PaymentOrder;
      verification: { found: boolean; tx_status: string; committed: boolean; meets_expected: boolean; error_reason?: string };
    }>(`/api/payments/orders/${orderId}/verify`, { method: "POST", body: JSON.stringify(body) }),
  listAnchors: (agentId: string) => req<{ anchors: MemoryAnchor[] }>(`/api/agents/${agentId}/anchors`),
  createAnchor: (agentId: string) => req<{ anchor: MemoryAnchor }>(`/api/agents/${agentId}/anchors`, { method: "POST" }),

  // Expert Marketplace Access & Revenue Split
  agentAccess: (agentId: string, sessionId = "") =>
    req<{ access: AgentAccessStatus }>(
      `/api/agents/${encodeURIComponent(agentId)}/access${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ""}`
    ),
  createAgentAccessOrder: (agentId: string, body: { asset: "CKB" | "SUSD"; sender_address?: string }) =>
    req<{ order: AgentAccessOrder; explorer_url_prefix: string }>(
      `/api/agents/${encodeURIComponent(agentId)}/access/orders`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  verifyAgentAccessOrder: (orderId: string, body: { tx_hash: string; sender_address?: string }) =>
    req<{
      order: AgentAccessOrder;
      pass?: AgentPass;
      verified: boolean;
      tx_status?: string;
      message?: string;
    }>(`/api/access-orders/${encodeURIComponent(orderId)}/verify`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  creatorEarnings: () =>
    req<{
      earnings: CreatorEarnings;
      active_passes: AgentPass[];
      default_platform_fee_bps: number;
    }>("/api/creator/earnings"),

  // Admin
  adminStats: () =>
    req<{
      stats: AdminStats;
      treasury_address: string;
      treasury_ckb_shannons: number;
      treasury_susd_base: number;
      anchor_address: string;
      claude_enabled: boolean;
      voyage_enabled: boolean;
      elevenlabs_enabled: boolean;
    }>("/api/admin/stats"),
  adminTiers: () => req<{ tiers: Tier[] }>("/api/admin/tiers"),
  adminUpsertTier: (id: string, body: Tier) =>
    req<{ tier: Tier }>(`/api/admin/tiers/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  adminUsers: (q = "") => req<{ users: User[] }>(`/api/admin/users?q=${encodeURIComponent(q)}`),
  adminUpdateUser: (id: string, body: { role?: string; tier_id?: string; status?: string; extend_days?: number }) =>
    req<{ user: User }>(`/api/admin/users/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  adminPayments: () => req<{ orders: PaymentOrder[] }>("/api/admin/payments"),
  adminReverifyPayment: (orderId: string) =>
    req<{ order: PaymentOrder }>(`/api/admin/payments/${orderId}/reverify`, { method: "POST" }),
  adminSettings: () =>
    req<{ default_platform_fee_bps: number; default_creator_bps: number; treasury_address: string }>("/api/admin/settings"),
  adminUpdateSettings: (body: { default_platform_fee_bps: number }) =>
    req<{ default_platform_fee_bps: number; default_creator_bps: number }>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  adminAI: () => req<AISettings>("/api/admin/ai"),
  adminUpdateAI: (body: Partial<AISettingsValues>) =>
    req<AISettings>("/api/admin/ai", { method: "PUT", body: JSON.stringify(body) }),
  adminReindexEmbeddings: () => req<AISettings>("/api/admin/ai/reindex", { method: "POST" }),
  adminMarketplace: () =>
    req<{ orders: AgentAccessOrder[]; default_platform_fee_bps: number }>("/api/admin/marketplace"),
  adminMarkPayoutPaid: (orderId: string, body: { payout_tx_hash: string }) =>
    req<{ order: AgentAccessOrder }>(`/api/admin/marketplace/${encodeURIComponent(orderId)}/mark-paid`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  adminAudit: () => req<{ logs: any[] }>("/api/admin/audit"),
};

export interface StreamHandlers {
  onRecall?: (memories: RecalledRef[]) => void;
  onMood?: (mood: string) => void;
  onDelta?: (text: string) => void;
  onDone?: (payload: { message: ChatMessage; usage: any; model: string; demo_mode?: boolean }) => void;
  onPaymentRequired?: (payload: { error: string; access?: AgentAccessStatus }) => void;
  onError?: (err: string) => void;
}

export async function streamChat(sessionId: string, message: string, handlers: StreamHandlers): Promise<void> {
  const res = await fetch(`/api/sessions/${sessionId}/chat`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });

  if (!res.ok) {
    const t = await res.text();
    let parsed: any = {};
    try {
      parsed = JSON.parse(t);
    } catch {}
    const msg = parsed.error || `HTTP ${res.status}`;
    if (res.status === 402 || parsed.payment_required) {
      handlers.onPaymentRequired?.({ error: msg, access: parsed.access });
      return;
    }
    handlers.onError?.(msg);
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      let event = "message";
      let dataStr = "";
      for (const line of part.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const data = JSON.parse(dataStr);
        if (event === "recall") handlers.onRecall?.(data.memories || []);
        else if (event === "mood") handlers.onMood?.(data.mood || "calm");
        else if (event === "delta") handlers.onDelta?.(data.text || "");
        else if (event === "done") handlers.onDone?.(data);
        else if (event === "error") handlers.onError?.(data.error || "Stream error");
      } catch {}
    }
  }
}

// Voice playback: prioritizes ElevenLabs API audio/mpeg, seamlessly falls back to browser Web Speech API.
let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakText(
  agentId: string,
  text: string,
  onStart?: (engine: "elevenlabs" | "web_speech") => void,
  onEnd?: () => void
): Promise<"elevenlabs" | "web_speech"> {
  stopSpeaking();
  const clean = text.replace(/\*+/g, "").replace(/`+/g, "").trim();
  if (!clean) {
    onEnd?.();
    return "web_speech";
  }
  try {
    const res = await fetch("/api/voice/tts", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent_id: agentId, text: clean }),
    });
    const mode = res.headers.get("X-Voice-Mode");
    if (res.ok && mode === "elevenlabs") {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudio = audio;
      onStart?.("elevenlabs");
      audio.onended = () => {
        URL.revokeObjectURL(url);
        currentAudio = null;
        onEnd?.();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        currentAudio = null;
        onEnd?.();
      };
      await audio.play();
      return "elevenlabs";
    }
  } catch {
    // fall through to Web Speech API
  }

  // Browser Web Speech API fallback (English default, auto-switches to Vietnamese if text contains Vietnamese diacritics)
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    const utter = new SpeechSynthesisUtterance(clean);
    const hasVi = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(clean);
    utter.lang = hasVi ? "vi-VN" : "en-US";
    utter.rate = 0.96;
    const voices = window.speechSynthesis.getVoices();
    const targetPrefix = hasVi ? "vi" : "en";
    const matchedVoice = voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));
    if (matchedVoice) utter.voice = matchedVoice;
    utter.onstart = () => onStart?.("web_speech");
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utter);
  } else {
    onEnd?.();
  }
  return "web_speech";
}

export function formatBaseUnits(base: number, decimals = 8): string {
  const v = base / Math.pow(10, decimals);
  return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 4 });
}
