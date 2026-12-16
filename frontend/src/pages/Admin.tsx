import { useEffect, useMemo, useState } from "react";
import {
  Layers,
  Activity,
  RefreshCw,
  Save,
  Search,
  CheckCircle2,
  Copy,
  ExternalLink,
  CalendarPlus,
  Clock,
  AlertTriangle,
  X,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, formatBaseUnits } from "../lib/api";
import { friendlyOrderStatus, friendlyTierName } from "../lib/labels";
import type { AdminStats, AgentAccessOrder, AISettings, PaymentOrder, Tier, User } from "../lib/types";
import {
  AdminVaultShieldIcon,
  CKBTokenIcon,
  DomainExpertEmblem,
  LivingMemoryEmblem,
  RelationshipsBondIcon,
  RevenueSplitIcon,
  SoulAnchorIcon,
  SUSDTokenIcon,
  TelemetryEngineIcon,
  TierCrestIcon,
  WalletVaultIcon,
} from "../components/BrandIcons";
import { SpotlightCard } from "../components/SpotlightCard";
import { CustomSelect, CustomSlider, SwitchToggle, TextArea, TextInput } from "../components/ui/FormControls";
import { useConfirm } from "../components/ui/ConfirmModal";
import { useToast } from "../components/ui/Toast";
import { AIModelsPanel } from "../components/admin/AIModelsPanel";
import { ModelPicker } from "../components/admin/ModelPicker";

type AdminTab = "overview" | "tiers" | "ai" | "users" | "payments" | "marketplace" | "audit";

interface AuditEntry {
  id: number;
  actor_user_id: string;
  action: string;
  target_type: string;
  target_id: string;
  detail_json: string;
  created_at: string;
}

const ROLE_OPTIONS = [
  { value: "user", label: "Member", dotColor: "#94A3B8" },
  { value: "moderator", label: "Moderator", dotColor: "#38BDF8" },
  { value: "admin", label: "Admin", dotColor: "#A78BFA" },
  { value: "super_admin", label: "Super Admin", dotColor: "#F59E0B" },
];

const ROLE_FILTER_OPTIONS = [
  { value: "", label: "All Roles" },
  ...ROLE_OPTIONS,
];

const STATUS_FILTER_OPTIONS = [
  { value: "", label: "All Statuses" },
  { value: "active", label: "Active", dotColor: "#34D399" },
  { value: "suspended", label: "Suspended", dotColor: "#FB7185" },
];

const AUDIT_ACTION_META: Record<string, { label: string; tone: string; group: string }> = {
  admin_upsert_tier: { label: "Plan Updated", tone: "bg-sky-500/15 text-sky-200 border-sky-400/30", group: "tiers" },
  admin_update_ai_models: { label: "AI Models Changed", tone: "bg-violet-500/15 text-violet-200 border-violet-400/30", group: "tiers" },
  admin_update_user: { label: "Account Updated", tone: "bg-indigo-500/15 text-indigo-200 border-indigo-400/30", group: "users" },
  admin_update_settings: { label: "Split Rate Updated", tone: "bg-amber-500/15 text-amber-200 border-amber-400/30", group: "marketplace" },
  admin_mark_payout_paid: { label: "Creator Payout Settled", tone: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30", group: "marketplace" },
  payment_confirmed: { label: "Payment Confirmed", tone: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30", group: "payments" },
  admin_reverify_payment: { label: "Payment Rechecked", tone: "bg-amber-500/15 text-amber-200 border-amber-400/30", group: "payments" },
};

function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatShortDate(iso?: string): string {
  if (!iso) return "No expiry";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatCompactNum(n: number): string {
  if (!n) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function shortHash(h: string, head = 10, tail = 6): string {
  if (!h) return "";
  if (h.length <= head + tail + 3) return h;
  return `${h.slice(0, head)}…${h.slice(-tail)}`;
}

function orderStatusBadgeClass(status: string): string {
  switch (status) {
    case "confirmed":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-400/30";
    case "confirming":
    case "pending":
      return "bg-amber-500/15 text-amber-200 border-amber-400/30";
    case "failed":
    case "expired":
      return "bg-rose-500/15 text-rose-300 border-rose-400/30";
    default:
      return "bg-white/[0.06] text-slate-300 border-white/[0.12]";
  }
}

function summarizeAuditDetail(raw: string): string {
  if (!raw || raw === "{}" || raw === "null") return "";
  try {
    const obj = JSON.parse(raw);
    if (typeof obj !== "object" || obj === null) return String(obj);
    const parts: string[] = [];
    if (obj.role) parts.push(`role → ${obj.role}`);
    if (obj.tier_id) parts.push(`plan → ${friendlyTierName(obj.tier_id)}`);
    if (obj.status) parts.push(`status → ${obj.status}`);
    if (obj.extend_days) parts.push(`+${obj.extend_days}d`);
    if (obj.default_platform_fee_bps !== undefined) {
      const pct = Math.round(Number(obj.default_platform_fee_bps) / 100);
      parts.push(`platform ${pct}% / creator ${100 - pct}%`);
    }
    if (obj.payout_tx_hash) parts.push(`tx ${shortHash(String(obj.payout_tx_hash), 8, 6)}`);
    if (obj.name && obj.claude_model) parts.push(`${obj.name} · ${obj.claude_model}`);
    if (parts.length > 0) return parts.join(" · ");
    const keys = Object.keys(obj).slice(0, 4);
    return keys.map((k) => `${k}: ${String(obj[k]).slice(0, 24)}`).join(" · ");
  } catch {
    return raw.slice(0, 80);
  }
}

export function Admin() {
  const { user: currentUser, health, refresh: refreshAuth } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [treasury, setTreasury] = useState<{
    addr: string;
    ckb: number;
    susd: number;
    anchor: string;
    claude: boolean;
    voyage: boolean;
    elevenlabs: boolean;
  }>({
    addr: "",
    ckb: 0,
    susd: 0,
    anchor: "",
    claude: false,
    voyage: false,
    elevenlabs: false,
  });

  const [tiers, setTiers] = useState<Tier[]>([]);
  const [dirtyTiers, setDirtyTiers] = useState<Record<string, boolean>>({});
  const [savingTierId, setSavingTierId] = useState<string | null>(null);

  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [tierFilter, setTierFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const [payments, setPayments] = useState<PaymentOrder[]>([]);
  const [payFilter, setPayFilter] = useState<"" | "confirmed" | "pending" | "failed">("");
  const [paySearch, setPaySearch] = useState("");
  const [recheckingId, setRecheckingId] = useState<string | null>(null);

  const [mktOrders, setMktOrders] = useState<AgentAccessOrder[]>([]);
  const [mktFilter, setMktFilter] = useState<"" | "needs_payout" | "settled" | "pending">("");
  const [feePct, setFeePct] = useState(20);
  const [savedFeePct, setSavedFeePct] = useState(20);
  const [savingSplit, setSavingSplit] = useState(false);
  const [payoutDrafts, setPayoutDrafts] = useState<Record<string, string>>({});
  const [settlingOrderId, setSettlingOrderId] = useState<string | null>(null);

  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [aiData, setAiData] = useState<AISettings | null>(null);
  const [auditGroup, setAuditGroup] = useState("");
  const [auditSearch, setAuditSearch] = useState("");

  const explorerTxPrefix = health?.ckb_explorer_tx || "https://pudge.explorer.nervos.org/transaction/";
  const explorerAddrPrefix = "https://pudge.explorer.nervos.org/address/";

  const copyText = (val: string, label: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    toast.success(`Copied ${label}`);
  };

  const loadAll = async (queryOverride?: string) => {
    setRefreshing(true);
    try {
      const q = queryOverride !== undefined ? queryOverride : search;
      const [st, tr, us, py, mk, au, ai] = await Promise.all([
        api.adminStats(),
        api.adminTiers(),
        api.adminUsers(q),
        api.adminPayments(),
        api.adminMarketplace(),
        api.adminAudit(),
        api.adminAI(),
      ]);
      setAiData(ai);
      setStats(st.stats);
      setTreasury({
        addr: st.treasury_address,
        ckb: st.treasury_ckb_shannons,
        susd: st.treasury_susd_base,
        anchor: st.anchor_address,
        claude: st.claude_enabled,
        voyage: st.voyage_enabled,
        elevenlabs: st.elevenlabs_enabled,
      });
      setTiers(tr.tiers || []);
      setDirtyTiers({});
      setUsers(us.users || []);
      setPayments(py.orders || []);
      setMktOrders(mk.orders || []);
      const pct = Math.round((mk.default_platform_fee_bps ?? 2000) / 100);
      setFeePct(pct);
      setSavedFeePct(pct);
      setAudits(au.logs || []);
    } catch (ex: any) {
      toast.error(ex.message || "Could not load admin data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAll("");
  }, []);

  const updateTierLocal = (idx: number, patch: Partial<Tier>) => {
    setTiers((prev) =>
      prev.map((x, i) => {
        if (i !== idx) return x;
        setDirtyTiers((d) => ({ ...d, [x.id]: true }));
        return { ...x, ...patch };
      })
    );
  };

  const saveTier = async (t: Tier) => {
    setSavingTierId(t.id);
    try {
      await api.adminUpsertTier(t.id, t);
      toast.success(`Saved ${friendlyTierName(t.id, t.name)} plan settings!`);
      setDirtyTiers((d) => ({ ...d, [t.id]: false }));
      await Promise.all([loadAll(), refreshAuth()]);
    } catch (ex: any) {
      toast.error(ex.message || "Could not save plan");
    } finally {
      setSavingTierId(null);
    }
  };

  const updateUser = async (u: User, patch: { role?: string; tier_id?: string; status?: string; extend_days?: number }) => {
    const isSelf = currentUser?.id === u.id;
    if (isSelf && patch.status === "suspended") {
      toast.error("You cannot suspend your own active admin account.");
      return;
    }
    if (isSelf && patch.role && patch.role !== "admin" && patch.role !== "super_admin") {
      const ok = await confirm({
        title: "Demote your own admin role?",
        description: "Changing your role below Admin will remove your access to the Admin Center.",
        confirmText: "Change Role",
        cancelText: "Cancel",
        danger: true,
      });
      if (!ok) return;
    }
    if (patch.status === "suspended") {
      const ok = await confirm({
        title: `Suspend ${u.display_name || u.email}?`,
        description: "This member will be unable to sign in or use their profiles until reactivated.",
        confirmText: "Suspend Account",
        cancelText: "Cancel",
        danger: true,
      });
      if (!ok) return;
    }

    setBusyUserId(u.id);
    try {
      await api.adminUpdateUser(u.id, patch);
      toast.success(`Updated account ${u.email}!`);
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message || "Could not update user");
    } finally {
      setBusyUserId(null);
    }
  };

  const saveSplitSettings = async () => {
    setSavingSplit(true);
    try {
      await api.adminUpdateSettings({ default_platform_fee_bps: feePct * 100 });
      toast.success(`Updated revenue split: ${100 - feePct}% Creator / ${feePct}% Platform`);
      setSavedFeePct(feePct);
      await Promise.all([loadAll(), refreshAuth()]);
    } catch (ex: any) {
      toast.error(ex.message || "Could not update fee settings");
    } finally {
      setSavingSplit(false);
    }
  };

  const markPayoutPaid = async (orderId: string) => {
    const tx = (payoutDrafts[orderId] || "").trim();
    if (!tx) {
      toast.error("Enter the payout transaction hash or settlement reference first.");
      return;
    }
    setSettlingOrderId(orderId);
    try {
      await api.adminMarkPayoutPaid(orderId, { payout_tx_hash: tx });
      toast.success("Marked creator payout as settled!");
      setPayoutDrafts((p) => ({ ...p, [orderId]: "" }));
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message || "Could not mark payout paid");
    } finally {
      setSettlingOrderId(null);
    }
  };

  const recheckPayment = async (orderId: string) => {
    setRecheckingId(orderId);
    try {
      await api.adminReverifyPayment(orderId);
      toast.info("Rechecked transaction status on CKB Testnet.");
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message || "Could not recheck transaction");
    } finally {
      setRecheckingId(null);
    }
  };

  const tierOptions = useMemo(
    () => tiers.map((t) => ({ value: t.id, label: friendlyTierName(t.id, t.name) })),
    [tiers]
  );

  const tierFilterOptions = useMemo(
    () => [{ value: "", label: "All Plans" }, ...tierOptions],
    [tierOptions]
  );

  const userLookup = useMemo(() => {
    const map: Record<string, User> = {};
    for (const u of users) map[u.id] = u;
    return map;
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (tierFilter && u.tier_id !== tierFilter) return false;
      if (statusFilter && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (u.email || "").toLowerCase().includes(q) ||
        (u.display_name || "").toLowerCase().includes(q) ||
        (u.wallet_address || "").toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, tierFilter, statusFilter]);

  const filteredPayments = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    return payments.filter((p) => {
      if (payFilter === "confirmed" && p.status !== "confirmed") return false;
      if (payFilter === "pending" && p.status !== "pending" && p.status !== "confirming") return false;
      if (payFilter === "failed" && p.status !== "failed" && p.status !== "expired") return false;
      if (!q) return true;
      return (
        (p.user_email || p.user_id).toLowerCase().includes(q) ||
        (p.tx_hash || "").toLowerCase().includes(q) ||
        friendlyTierName(p.target_tier_id).toLowerCase().includes(q)
      );
    });
  }, [payments, payFilter, paySearch]);

  const filteredMktOrders = useMemo(() => {
    return mktOrders.filter((o) => {
      if (mktFilter === "needs_payout") return o.status === "confirmed" && o.payout_status === "unpaid";
      if (mktFilter === "settled") return o.payout_status === "direct_paid" || o.payout_status === "paid";
      if (mktFilter === "pending") return o.status !== "confirmed";
      return true;
    });
  }, [mktOrders, mktFilter]);

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return audits.filter((l) => {
      const meta = AUDIT_ACTION_META[l.action];
      if (auditGroup && meta?.group !== auditGroup) return false;
      if (!q) return true;
      const actor = userLookup[l.actor_user_id];
      return (
        l.action.toLowerCase().includes(q) ||
        (meta?.label || "").toLowerCase().includes(q) ||
        l.target_id.toLowerCase().includes(q) ||
        (actor?.email || "").toLowerCase().includes(q) ||
        (l.detail_json || "").toLowerCase().includes(q)
      );
    });
  }, [audits, auditGroup, auditSearch, userLookup]);

  const hasPendingPayouts =
    (stats?.marketplace_creator_pending_susd_base || 0) > 0 ||
    (stats?.marketplace_creator_pending_ckb_shannons || 0) > 0;

  const needsPayoutCount = mktOrders.filter((o) => o.status === "confirmed" && o.payout_status === "unpaid").length;

  return (
    <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="surface-elevated rounded-[24px] sm:rounded-[30px] p-4 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-amber-300 font-medium">
            <AdminVaultShieldIcon className="w-4 h-4" /> Admin Center · RBAC &amp; Treasury
          </div>
          <h1 className="font-display text-xl sm:text-3xl font-bold text-white mt-0.5 sm:mt-1">Infinity Memories Admin</h1>
          <p className="hidden sm:block text-xs text-slate-400 mt-1">
            Configure subscription plans, member access roles, CKB/SUSD revenue splits, and live platform health.
          </p>
        </div>
        <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-2.5 shrink-0">
          {currentUser && (
            <div className="h-9 sm:h-10 inline-flex items-center gap-2 px-3 sm:px-3.5 rounded-full bg-white/[0.04] border border-white/[0.1] text-xs">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              <span className="text-amber-200 font-semibold capitalize">
                {currentUser.role.replace("_", " ")}
              </span>
              <span className="text-slate-400 hidden sm:inline">· {currentUser.email}</span>
            </div>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadAll()}
            className="h-9 sm:h-10 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 rounded-full text-xs font-medium bg-white/[0.05] border border-white/[0.12] text-sky-300 hover:bg-white/[0.1] transition whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {/* Navigation Tabs — Horizontal snap-scroll pill rail on mobile */}
      <div className="flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap gap-1.5 p-1.5 rounded-2xl surface-panel w-full md:w-fit">
        {(
          [
            { k: "overview", l: "Overview", icon: <Activity className="w-4 h-4" /> },
            { k: "tiers", l: "Plans & Access", icon: <Layers className="w-4 h-4" />, count: tiers.length },
            { k: "ai", l: "AI Models", icon: <Sparkles className="w-4 h-4" /> },
            { k: "users", l: "Users", icon: <RelationshipsBondIcon className="w-4 h-4" />, count: users.length },
            { k: "payments", l: "Subscriptions", icon: <RevenueSplitIcon className="w-4 h-4" />, count: payments.length },
            {
              k: "marketplace",
              l: "Expert Split",
              icon: <DomainExpertEmblem className="w-4 h-4" />,
              count: mktOrders.length,
              alert: needsPayoutCount > 0,
            },
            { k: "audit", l: "Activity Log", icon: <AdminVaultShieldIcon className="w-4 h-4" />, count: audits.length },
          ] as { k: AdminTab; l: string; icon: React.ReactNode; count?: number; alert?: boolean }[]
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={`h-9 inline-flex items-center gap-2 px-3.5 rounded-xl text-xs font-medium border whitespace-nowrap transition ${
              tab === t.k
                ? "bg-amber-400/15 text-amber-200 border-amber-400/30"
                : "border-transparent text-slate-400 hover:text-white hover:bg-white/[0.04]"
            }`}
          >
            {t.icon}
            <span>{t.l}</span>
            {t.count !== undefined && !loading && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                  t.alert
                    ? "bg-amber-400/25 text-amber-200"
                    : tab === t.k
                    ? "bg-amber-400/20 text-amber-100"
                    : "bg-white/[0.06] text-slate-400"
                }`}
              >
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ===================================================================
          TAB 1: OVERVIEW
         =================================================================== */}
      {tab === "overview" && (
        <div className="space-y-6">
          {loading || !stats ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="surface-panel rounded-[20px] sm:rounded-[24px] p-4 sm:p-5 h-[112px] sm:h-[132px] animate-pulse space-y-2.5">
                    <div className="h-3 w-20 rounded bg-white/10" />
                    <div className="h-6 w-24 rounded bg-white/15" />
                    <div className="h-3 w-28 rounded bg-white/10" />
                  </div>
                ))}
              </div>
              <div className="grid lg:grid-cols-12 gap-4 sm:gap-5">
                <div className="lg:col-span-7 surface-panel rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 h-[200px] sm:h-[220px] animate-pulse" />
                <div className="lg:col-span-5 surface-panel rounded-[24px] sm:rounded-[28px] p-4 sm:p-6 h-[200px] sm:h-[220px] animate-pulse" />
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 items-stretch">
                <StatCard
                  icon={<RelationshipsBondIcon className="w-4 h-4" />}
                  iconTone="bg-sky-500/15 border-sky-400/25"
                  label="Total Users"
                  val={stats.total_users.toLocaleString()}
                  sub={`Starter ${stats.users_by_tier.free || 0} · Keeper ${stats.users_by_tier.seeker || 0} · Eternal ${
                    stats.users_by_tier.eternal || 0
                  }`}
                />
                <StatCard
                  icon={<LivingMemoryEmblem className="w-4 h-4" />}
                  iconTone="bg-indigo-500/15 border-indigo-400/25"
                  label="Profiles / Experts"
                  val={`${stats.total_agents} / ${stats.total_expert_agents || 0}`}
                  sub={`${stats.total_memories} entries · ${stats.total_messages} chats · ${stats.total_anchors} CKB seals`}
                />
                <StatCard
                  icon={<SUSDTokenIcon className="w-4 h-4" />}
                  iconTone="bg-amber-500/15 border-amber-400/25"
                  label="Platform Split Fees"
                  val={`${formatBaseUnits(stats.marketplace_platform_susd_base || 0)} SUSD`}
                  sub={`+ ${formatBaseUnits(stats.marketplace_platform_ckb_shannons || 0)} CKB · ${
                    stats.total_access_orders || 0
                  } expert unlocks`}
                />
                <StatCard
                  icon={<CKBTokenIcon className="w-4 h-4" />}
                  iconTone="bg-emerald-500/15 border-emerald-400/25"
                  label="Subscription Revenue"
                  val={`${formatBaseUnits(stats.confirmed_susd_base)} SUSD`}
                  sub={`+ ${formatBaseUnits(stats.confirmed_ckb_shannons)} CKB · Cache ${stats.cache_hit_rate_pct.toFixed(0)}%`}
                />
              </div>

              <div className="grid lg:grid-cols-12 gap-5 items-stretch">
                {/* Treasury & Anchor Wallets */}
                <SpotlightCard variant="elevated" className="lg:col-span-7 rounded-[28px] p-6 h-full">
                  <div className="h-full flex flex-col justify-between space-y-5">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2 text-xs text-sky-300 font-semibold">
                          <WalletVaultIcon className="w-4 h-4" /> Treasury Wallet (CKB Testnet)
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyText(treasury.addr, "treasury address")}
                            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-full bg-white/[0.05] border border-white/[0.1] text-[11px] text-slate-300 hover:text-white hover:bg-white/[0.1] transition"
                          >
                            <Copy className="w-3 h-3" /> Copy
                          </button>
                          {treasury.addr && (
                            <a
                              href={`${explorerAddrPrefix}${treasury.addr}`}
                              target="_blank"
                              rel="noreferrer"
                              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-full bg-sky-500/10 border border-sky-400/25 text-[11px] text-sky-200 hover:bg-sky-500/20 transition"
                            >
                              Explorer <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div
                        title={treasury.addr}
                        className="p-3 rounded-2xl bg-[#040712]/80 border border-white/[0.07] text-[10.5px] text-slate-300 font-mono whitespace-nowrap overflow-x-auto"
                      >
                        {treasury.addr || "No treasury address configured"}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 pt-1">
                        <div className="p-3 sm:p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] flex items-center gap-2.5 sm:gap-3.5">
                          <CKBTokenIcon className="w-7 h-7 sm:w-9 sm:h-9 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[10.5px] sm:text-[11px] text-slate-400">Live CKB</div>
                            <div className="text-sm sm:text-xl font-bold text-white font-mono tabular-nums truncate">
                              {formatBaseUnits(treasury.ckb)} <span className="text-[10px] sm:text-xs text-emerald-300">CKB</span>
                            </div>
                          </div>
                        </div>
                        <div className="p-3 sm:p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] flex items-center gap-2.5 sm:gap-3.5">
                          <SUSDTokenIcon className="w-7 h-7 sm:w-9 sm:h-9 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[10.5px] sm:text-[11px] text-slate-400">Live SUSD</div>
                            <div className="text-sm sm:text-xl font-bold text-amber-300 font-mono tabular-nums truncate">
                              {formatBaseUnits(treasury.susd)} <span className="text-[10px] sm:text-xs text-amber-200/80">SUSD</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-2xl bg-[#040712]/60 border border-white/[0.06] flex items-center justify-between gap-2">
                          <span className="text-slate-400">Settlement Network</span>
                          <span className="text-sky-200 font-medium">CKB Testnet (Pudge)</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-[#040712]/60 border border-white/[0.06] flex items-center justify-between gap-2">
                          <span className="text-slate-400">Default Split Policy</span>
                          <span className="font-mono font-semibold text-emerald-300">
                            {100 - savedFeePct}% / {savedFeePct}%
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-white/[0.08] space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-slate-400">
                          <SoulAnchorIcon className="w-4 h-4 text-sky-300" /> CKB Seal Anchor Wallet
                        </span>
                        {treasury.anchor ? (
                          <button
                            type="button"
                            onClick={() => copyText(treasury.anchor, "anchor address")}
                            className="font-mono text-[11px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
                          >
                            {shortHash(treasury.anchor, 14, 10)} <Copy className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">Not loaded (offline SHA-256 seals active)</span>
                        )}
                      </div>

                      {hasPendingPayouts && (
                        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-400/25 flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-2 text-amber-200 text-xs">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>
                              Pending Creator Payouts:{" "}
                              <strong className="font-mono">
                                {formatBaseUnits(stats.marketplace_creator_pending_susd_base)} SUSD
                              </strong>{" "}
                              +{" "}
                              <strong className="font-mono">
                                {formatBaseUnits(stats.marketplace_creator_pending_ckb_shannons)} CKB
                              </strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setTab("marketplace")}
                            className="h-8 px-3 rounded-full bg-amber-400/20 text-amber-100 text-[11px] font-semibold hover:bg-amber-400/30 transition"
                          >
                            Settle Now
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </SpotlightCard>

                {/* System Health & Prompt Cache Telemetry */}
                <div className="lg:col-span-5 surface-panel rounded-[28px] p-6 flex flex-col justify-between space-y-5">
                  <div className="space-y-3">
                    <div className="inline-flex items-center gap-2 text-xs text-indigo-300 font-semibold">
                      <TelemetryEngineIcon className="w-4 h-4" /> AI &amp; Infrastructure Status
                    </div>
                    <div className="space-y-2 text-xs">
                      <StatusRow
                        label="Claude AI Conversation Engine"
                        ok={treasury.claude}
                        onText="Live API"
                        offText="Demo Fallback"
                      />
                      <StatusRow
                        label="Voyage AI Semantic Embeddings"
                        ok={treasury.voyage}
                        onText="Connected"
                        offText="Keyword Fallback"
                      />
                      <StatusRow
                        label="ElevenLabs Voice Cloning"
                        ok={treasury.elevenlabs}
                        onText="Connected"
                        offText="Web Speech Fallback"
                      />
                      <StatusRow
                        label="CKB L1 On-Chain Seal Signer"
                        ok={Boolean(treasury.anchor)}
                        onText="Key Loaded"
                        offText="Hash-Only Mode"
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-white/[0.08] space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">Prompt Cache Hit Rate</span>
                      <span className="font-mono font-bold text-emerald-300 tabular-nums">
                        {stats.cache_hit_rate_pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden border border-white/[0.06]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, stats.cache_hit_rate_pct))}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                      <div className="p-2 rounded-xl bg-[#040712]/70 border border-white/[0.06]">
                        <div className="text-[10px] text-slate-500">Input</div>
                        <div className="font-mono text-xs font-semibold text-white tabular-nums">
                          {formatCompactNum(stats.total_input_tokens)}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[#040712]/70 border border-white/[0.06]">
                        <div className="text-[10px] text-slate-500">Output</div>
                        <div className="font-mono text-xs font-semibold text-white tabular-nums">
                          {formatCompactNum(stats.total_output_tokens)}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-[#040712]/70 border border-white/[0.06]">
                        <div className="text-[10px] text-slate-500">Cache Read</div>
                        <div className="font-mono text-xs font-semibold text-emerald-300 tabular-nums">
                          {formatCompactNum(stats.total_cache_read_tokens)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 2: PLANS & ACCESS (TIERS)
         =================================================================== */}
      {tab === "tiers" && (
        <div className="grid lg:grid-cols-3 gap-5 items-stretch">
          {tiers.map((t, idx) => {
            const dirty = Boolean(dirtyTiers[t.id]);
            const saving = savingTierId === t.id;
            return (
              <div key={t.id} className="surface-panel rounded-[28px] p-6 flex flex-col justify-between space-y-4 text-xs">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <TierCrestIcon tierId={t.id} className="w-8 h-8 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-display text-sm font-bold text-white truncate">
                          {friendlyTierName(t.id, t.name)}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`inline-block w-1.5 h-1.5 rounded-full ${
                              t.is_active ? "bg-emerald-400" : "bg-slate-500"
                            }`}
                          />
                          <span className="text-[10px] text-slate-400">{t.is_active ? "Active" : "Hidden"}</span>
                          {dirty && <span className="text-[10px] text-amber-300 font-medium">· Unsaved</span>}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveTier(t)}
                      className={`h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-full text-xs font-semibold transition shrink-0 ${
                        dirty
                          ? "btn-luminous text-white"
                          : "bg-white/[0.06] border border-white/[0.12] text-slate-200 hover:bg-white/[0.12]"
                      }`}
                    >
                      <Save className="w-3.5 h-3.5" /> {saving ? "Saving…" : "Save"}
                    </button>
                  </div>

                  <TextInput
                    label="Display name"
                    compact
                    value={t.name}
                    onChange={(e) => updateTierLocal(idx, { name: e.target.value })}
                  />
                  <TextArea
                    label="Plan summary"
                    rows={2}
                    value={t.description || ""}
                    onChange={(e) => updateTierLocal(idx, { description: e.target.value })}
                    placeholder="Short plan pitch shown on Billing & Landing..."
                  />
                  <ModelPicker
                    label="Claude model"
                    compact
                    value={t.claude_model}
                    options={aiData?.catalog.claude_models ?? []}
                    defaultLabel={`Platform default${aiData ? ` (${aiData.settings.default_model})` : ""}`}
                    onChange={(v) => updateTierLocal(idx, { claude_model: v })}
                  />

                  <div className="grid grid-cols-3 gap-2">
                    <TextInput
                      label="Profiles"
                      compact
                      mono
                      type="number"
                      min={1}
                      value={t.max_agents}
                      onChange={(e) => updateTierLocal(idx, { max_agents: Math.max(0, +e.target.value) })}
                    />
                    <TextInput
                      label="Entries"
                      compact
                      mono
                      type="number"
                      min={1}
                      value={t.max_memories}
                      onChange={(e) => updateTierLocal(idx, { max_memories: Math.max(0, +e.target.value) })}
                    />
                    <TextInput
                      label="Chats/day"
                      compact
                      mono
                      type="number"
                      min={1}
                      value={t.daily_messages}
                      onChange={(e) => updateTierLocal(idx, { daily_messages: Math.max(0, +e.target.value) })}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <TextInput
                      label="Price CKB"
                      compact
                      mono
                      type="number"
                      min={0}
                      value={t.price_ckb_shannons / 1e8}
                      onChange={(e) =>
                        updateTierLocal(idx, { price_ckb_shannons: Math.max(0, Math.round(+e.target.value * 1e8)) })
                      }
                    />
                    <TextInput
                      label="Price SUSD"
                      compact
                      mono
                      type="number"
                      min={0}
                      value={t.price_susd_base / 1e8}
                      onChange={(e) =>
                        updateTierLocal(idx, { price_susd_base: Math.max(0, Math.round(+e.target.value * 1e8)) })
                      }
                    />
                    <TextInput
                      label="Days"
                      compact
                      mono
                      type="number"
                      min={0}
                      value={t.duration_days}
                      onChange={(e) => updateTierLocal(idx, { duration_days: Math.max(0, +e.target.value) })}
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-3 border-t border-white/[0.08]">
                  <SwitchToggle
                    label="Plan visible on Billing & Landing"
                    checked={t.is_active}
                    onChange={(v) => updateTierLocal(idx, { is_active: v })}
                  />
                  <SwitchToggle
                    label="Family privacy codes & circle locks"
                    checked={t.allow_privacy_scopes}
                    onChange={(v) => updateTierLocal(idx, { allow_privacy_scopes: v })}
                  />
                  <SwitchToggle
                    label="Personal voice cloning"
                    checked={t.allow_voice}
                    onChange={(v) => updateTierLocal(idx, { allow_voice: v })}
                  />
                  <SwitchToggle
                    label="Permanent originality seal on CKB"
                    checked={t.allow_anchor}
                    onChange={(v) => updateTierLocal(idx, { allow_anchor: v })}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ===================================================================
          TAB 3: USERS & RBAC
         =================================================================== */}
      {tab === "ai" && <AIModelsPanel data={aiData} onChange={setAiData} />}

      {tab === "users" && (
        <div className="surface-panel rounded-[28px] p-6 space-y-5">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              loadAll(search);
            }}
            className="flex flex-col lg:flex-row lg:items-center justify-between gap-3"
          >
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 flex-1">
              <div className="col-span-2 sm:w-72">
                <TextInput
                  compact
                  icon={<Search className="w-3.5 h-3.5" />}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search email, name, or CKB address..."
                />
              </div>
              <div className="sm:w-40">
                <CustomSelect compact value={roleFilter} options={ROLE_FILTER_OPTIONS} onChange={setRoleFilter} />
              </div>
              <div className="sm:w-40">
                <CustomSelect compact value={tierFilter} options={tierFilterOptions} onChange={setTierFilter} />
              </div>
              <div className="col-span-2 sm:col-span-1 sm:w-36">
                <CustomSelect compact value={statusFilter} options={STATUS_FILTER_OPTIONS} onChange={setStatusFilter} />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(search || roleFilter || tierFilter || statusFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setRoleFilter("");
                    setTierFilter("");
                    setStatusFilter("");
                    loadAll("");
                  }}
                  className="h-9 inline-flex items-center gap-1 px-3 rounded-2xl bg-white/[0.05] border border-white/[0.1] text-slate-300 hover:text-white text-xs transition"
                >
                  <X className="w-3.5 h-3.5" /> Reset
                </button>
              )}
              <button
                type="submit"
                className="h-9 inline-flex items-center justify-center px-5 rounded-2xl btn-luminous text-white text-xs font-semibold shrink-0 whitespace-nowrap"
              >
                Search
              </button>
            </div>
          </form>

          {filteredUsers.length === 0 ? (
            <div className="rounded-2xl bg-[#040712]/60 border border-white/[0.07] p-10 text-center space-y-2">
              <RelationshipsBondIcon className="w-7 h-7 mx-auto opacity-80" />
              <div className="text-sm font-semibold text-white">No matching accounts</div>
              <p className="text-xs text-slate-400">Try clearing your search or role/plan filters.</p>
            </div>
          ) : (
            <>
              {/* Mobile Stacked User Cards */}
              <div className="md:hidden space-y-3">
                {filteredUsers.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const busy = busyUserId === u.id;
                  return (
                    <div
                      key={u.id}
                      className={`p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] space-y-3 text-xs ${
                        busy ? "opacity-60" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-white truncate">{u.display_name || "Unnamed"}</span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-200 text-[10px] font-medium shrink-0">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-slate-400 font-mono text-[11px] truncate mt-0.5">{u.email}</div>
                          {u.wallet_address ? (
                            <button
                              type="button"
                              onClick={() => copyText(u.wallet_address, "member CKB address")}
                              className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono text-sky-300/90"
                            >
                              <CKBTokenIcon className="w-3 h-3" />
                              {shortHash(u.wallet_address, 8, 6)}
                              <Copy className="w-2.5 h-2.5 opacity-70" />
                            </button>
                          ) : (
                            <div className="mt-1 text-[10px] text-slate-500">No CKB wallet linked</div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateUser(u, { status: u.status === "active" ? "suspended" : "active" })}
                          className={`h-8 inline-flex items-center justify-center px-3 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            u.status === "active"
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25"
                              : "bg-rose-500/15 text-rose-300 border border-rose-400/25"
                          }`}
                        >
                          {u.status === "active" ? "Active" : "Suspended"}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <CustomSelect
                          compact
                          value={u.role}
                          options={ROLE_OPTIONS}
                          onChange={(role) => updateUser(u, { role })}
                        />
                        <CustomSelect
                          compact
                          value={u.tier_id}
                          options={tierOptions}
                          onChange={(tier_id) => updateUser(u, { tier_id, extend_days: 30 })}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                        <span className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {u.tier_expires_at ? `Expires ${formatShortDate(u.tier_expires_at)}` : "No expiration"}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateUser(u, { extend_days: 30 })}
                          className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-sky-500/10 border border-sky-400/25 text-sky-200 text-[11px] font-medium whitespace-nowrap"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" /> +30 days
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-visible">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-white/[0.08]">
                  <tr>
                    <th className="py-2.5 pr-3">Account &amp; Wallet</th>
                    <th className="py-2.5 pr-3">Role</th>
                    <th className="py-2.5 pr-3">Plan &amp; Expiry</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">Quick Extend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredUsers.map((u) => {
                    const isSelf = currentUser?.id === u.id;
                    const busy = busyUserId === u.id;
                    return (
                      <tr key={u.id} className={busy ? "opacity-60" : ""}>
                        <td className="py-3.5 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-white">{u.display_name || "Unnamed"}</span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-200 text-[10px] font-medium">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-slate-400 font-mono text-[11px] mt-0.5">{u.email}</div>
                          {u.wallet_address ? (
                            <button
                              type="button"
                              onClick={() => copyText(u.wallet_address, "member CKB address")}
                              className="mt-1 inline-flex items-center gap-1 text-[10px] font-mono text-sky-300/90 hover:text-sky-200"
                              title={u.wallet_address}
                            >
                              <CKBTokenIcon className="w-3 h-3" />
                              {shortHash(u.wallet_address, 10, 8)}
                              <Copy className="w-2.5 h-2.5 opacity-70" />
                            </button>
                          ) : (
                            <div className="mt-1 text-[10px] text-slate-500">No CKB wallet linked</div>
                          )}
                        </td>
                        <td className="py-3.5 pr-3 w-44">
                          <CustomSelect
                            compact
                            value={u.role}
                            options={ROLE_OPTIONS}
                            onChange={(role) => updateUser(u, { role })}
                          />
                        </td>
                        <td className="py-3.5 pr-3 w-48">
                          <CustomSelect
                            compact
                            value={u.tier_id}
                            options={tierOptions}
                            onChange={(tier_id) => updateUser(u, { tier_id, extend_days: 30 })}
                          />
                          <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" />
                            {u.tier_expires_at ? `Expires ${formatShortDate(u.tier_expires_at)}` : "No expiration"}
                          </div>
                        </td>
                        <td className="py-3.5 pr-3">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => updateUser(u, { status: u.status === "active" ? "suspended" : "active" })}
                            className={`h-9 inline-flex items-center justify-center px-3.5 rounded-2xl text-[11px] font-medium whitespace-nowrap transition ${
                              u.status === "active"
                                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 hover:bg-emerald-500/25"
                                : "bg-rose-500/15 text-rose-300 border border-rose-400/25 hover:bg-rose-500/25"
                            }`}
                          >
                            {u.status === "active" ? "Active" : "Suspended"}
                          </button>
                        </td>
                        <td className="py-3.5 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => updateUser(u, { extend_days: 30 })}
                            className="h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-2xl bg-sky-500/10 border border-sky-400/25 text-sky-200 hover:bg-sky-500/20 text-[11px] font-medium whitespace-nowrap transition"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" /> +30 days
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 4: SUBSCRIPTION PAYMENTS
         =================================================================== */}
      {tab === "payments" && (
        <div className="surface-panel rounded-[28px] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { k: "", l: `All (${payments.length})` },
                  { k: "confirmed", l: `Confirmed (${payments.filter((p) => p.status === "confirmed").length})` },
                  {
                    k: "pending",
                    l: `Pending (${payments.filter((p) => p.status === "pending" || p.status === "confirming").length})`,
                  },
                  {
                    k: "failed",
                    l: `Failed (${payments.filter((p) => p.status === "failed" || p.status === "expired").length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.k || "all"}
                  type="button"
                  onClick={() => setPayFilter(f.k)}
                  className={`h-9 px-3.5 rounded-full text-xs font-medium border transition whitespace-nowrap ${
                    payFilter === f.k
                      ? "bg-white/[0.12] text-white border-white/25"
                      : "bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-white"
                  }`}
                >
                  {f.l}
                </button>
              ))}
            </div>
            <div className="w-full sm:w-64">
              <TextInput
                compact
                icon={<Search className="w-3.5 h-3.5" />}
                value={paySearch}
                onChange={(e) => setPaySearch(e.target.value)}
                placeholder="Search email, plan, or tx..."
              />
            </div>
          </div>

          {filteredPayments.length === 0 ? (
            <div className="rounded-2xl bg-[#040712]/60 border border-white/[0.07] p-10 text-center space-y-2">
              <RevenueSplitIcon className="w-7 h-7 mx-auto opacity-80" />
              <div className="text-sm font-semibold text-white">No subscription orders found</div>
              <p className="text-xs text-slate-400">
                CKB and SUSD plan upgrades will appear here automatically once members initiate checkout.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Stacked Subscription Cards */}
              <div className="md:hidden space-y-3">
                {filteredPayments.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-white font-semibold truncate">{p.user_email || p.user_id}</div>
                        <div className="inline-flex items-center gap-1.5 text-sky-200 text-[11px] mt-0.5">
                          <TierCrestIcon tierId={p.target_tier_id} className="w-3.5 h-3.5" />
                          {friendlyTierName(p.target_tier_id)}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${orderStatusBadgeClass(
                          p.status
                        )}`}
                      >
                        {friendlyOrderStatus(p.status)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                      <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-white">
                        {p.asset === "SUSD" ? <SUSDTokenIcon className="w-4 h-4" /> : <CKBTokenIcon className="w-4 h-4" />}
                        {formatBaseUnits(p.amount_base)} {p.asset}
                      </span>
                      <span className="text-[11px] text-slate-400">{formatDateTime(p.created_at)}</span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      {p.tx_hash ? (
                        <a
                          href={`${explorerTxPrefix}${p.tx_hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-300 hover:underline font-mono text-[11px] inline-flex items-center gap-1"
                        >
                          {shortHash(p.tx_hash, 8, 6)} <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-slate-500 text-[11px]">No tx submitted</span>
                      )}
                      {p.tx_hash && p.status !== "confirmed" && (
                        <button
                          type="button"
                          disabled={recheckingId === p.id}
                          onClick={() => recheckPayment(p.id)}
                          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 text-[11px] font-medium"
                        >
                          <RefreshCw className={`w-3 h-3 ${recheckingId === p.id ? "animate-spin" : ""}`} />
                          Recheck
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-white/[0.08]">
                  <tr>
                    <th className="py-2.5 pr-3">Member</th>
                    <th className="py-2.5 pr-3">Plan</th>
                    <th className="py-2.5 pr-3">Amount</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 pr-3">Transaction</th>
                    <th className="py-2.5 pr-3">Created</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3.5 pr-3 text-white font-medium">{p.user_email || p.user_id}</td>
                      <td className="py-3.5 pr-3">
                        <span className="inline-flex items-center gap-1.5 text-sky-200 font-medium">
                          <TierCrestIcon tierId={p.target_tier_id} className="w-4 h-4" />
                          {friendlyTierName(p.target_tier_id)}
                        </span>
                      </td>
                      <td className="py-3.5 pr-3 font-mono font-semibold text-white">
                        <span className="inline-flex items-center gap-1.5 tabular-nums">
                          {p.asset === "SUSD" ? (
                            <SUSDTokenIcon className="w-4 h-4" />
                          ) : (
                            <CKBTokenIcon className="w-4 h-4" />
                          )}
                          {formatBaseUnits(p.amount_base)} {p.asset}
                        </span>
                      </td>
                      <td className="py-3.5 pr-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium border ${orderStatusBadgeClass(
                            p.status
                          )}`}
                        >
                          {friendlyOrderStatus(p.status)}
                        </span>
                      </td>
                      <td className="py-3.5 pr-3 font-mono text-[11px]">
                        {p.tx_hash ? (
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={`${explorerTxPrefix}${p.tx_hash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sky-300 hover:underline inline-flex items-center gap-1"
                            >
                              {shortHash(p.tx_hash, 8, 6)} <ExternalLink className="w-3 h-3" />
                            </a>
                            <button
                              type="button"
                              onClick={() => copyText(p.tx_hash, "transaction hash")}
                              className="text-slate-500 hover:text-white"
                              title="Copy tx hash"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">Not submitted</span>
                        )}
                      </td>
                      <td className="py-3.5 pr-3 text-slate-400 whitespace-nowrap">{formatDateTime(p.created_at)}</td>
                      <td className="py-3.5 text-right">
                        {p.tx_hash && p.status !== "confirmed" ? (
                          <button
                            type="button"
                            disabled={recheckingId === p.id}
                            onClick={() => recheckPayment(p.id)}
                            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 hover:bg-amber-500/25 text-[11px] font-medium transition disabled:opacity-60"
                          >
                            <RefreshCw className={`w-3 h-3 ${recheckingId === p.id ? "animate-spin" : ""}`} />
                            {recheckingId === p.id ? "Checking…" : "Recheck"}
                          </button>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 5: EXPERT MARKETPLACE & REVENUE SPLIT
         =================================================================== */}
      {tab === "marketplace" && (
        <div className="space-y-6">
          <div className="surface-elevated rounded-[28px] p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-1 max-w-md">
                <div className="text-xs text-amber-300 font-medium">Global Expert Revenue Split</div>
                <h2 className="font-display text-xl font-bold text-white">
                  Creator {100 - feePct}% · Platform {feePct}%
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Applies automatically to newly created paid Expert Agents. Atomic on-chain splits deliver both shares
                  in a single CKB or SUSD transaction.
                </p>
              </div>
              <div className="flex-1 max-w-sm">
                <CustomSlider
                  label="Platform commission"
                  min={0}
                  max={50}
                  suffix="%"
                  value={feePct}
                  onChange={setFeePct}
                />
              </div>
              <button
                type="button"
                disabled={savingSplit}
                onClick={saveSplitSettings}
                className={`h-10 inline-flex items-center justify-center gap-2 px-5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  feePct !== savedFeePct
                    ? "btn-luminous text-white"
                    : "bg-white/[0.08] border border-white/[0.14] text-white hover:bg-white/[0.14]"
                }`}
              >
                <Save className="w-3.5 h-3.5" /> {savingSplit ? "Saving…" : "Save Split Rate"}
              </button>
            </div>

            {/* Visual dual-color split ratio bar */}
            <div className="space-y-1.5">
              <div className="h-2.5 rounded-full overflow-hidden flex bg-slate-900 border border-white/[0.08]">
                <div
                  className="bg-gradient-to-r from-emerald-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${100 - feePct}%` }}
                />
                <div
                  className="bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-300"
                  style={{ width: `${feePct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-emerald-300 font-medium">Creator Share: {100 - feePct}%</span>
                <span className="text-amber-300 font-medium">Platform Commission: {feePct}%</span>
              </div>
            </div>
          </div>

          {stats && (
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="surface-panel rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">Platform Fees Earned</div>
                  <div className="font-mono text-sm font-bold text-amber-300 mt-1 flex items-center gap-2 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <SUSDTokenIcon className="w-3.5 h-3.5" />
                      {formatBaseUnits(stats.marketplace_platform_susd_base || 0)}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CKBTokenIcon className="w-3.5 h-3.5" />
                      {formatBaseUnits(stats.marketplace_platform_ckb_shannons || 0)}
                    </span>
                  </div>
                </div>
                <DomainExpertEmblem className="w-5 h-5" />
              </div>
              <div className="surface-panel rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">Pending Creator Payouts</div>
                  <div className="font-mono text-sm font-bold text-white mt-1 flex items-center gap-2 tabular-nums">
                    <span className="inline-flex items-center gap-1 text-amber-200">
                      <SUSDTokenIcon className="w-3.5 h-3.5" />
                      {formatBaseUnits(stats.marketplace_creator_pending_susd_base || 0)}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-200">
                      <CKBTokenIcon className="w-3.5 h-3.5" />
                      {formatBaseUnits(stats.marketplace_creator_pending_ckb_shannons || 0)}
                    </span>
                  </div>
                </div>
                <Clock className="w-4 h-4 text-sky-300/70" />
              </div>
              <div className="surface-panel rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400">Total Expert Unlocks</div>
                  <div className="font-mono text-sm font-bold text-white mt-1 tabular-nums">
                    {stats.total_access_orders || 0} orders
                  </div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-300/70" />
              </div>
            </div>
          )}

          <div className="surface-panel rounded-[28px] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-sm font-semibold text-white">Expert Q&amp;A Orders &amp; Creator Payouts</span>
                <span className="text-xs text-slate-400 ml-2">({filteredMktOrders.length} shown)</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { k: "", l: "All" },
                    { k: "needs_payout", l: `Needs Payout (${needsPayoutCount})` },
                    { k: "settled", l: "Settled / Direct" },
                    { k: "pending", l: "Awaiting Buyer" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.k || "all"}
                    type="button"
                    onClick={() => setMktFilter(f.k)}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium border transition whitespace-nowrap ${
                      mktFilter === f.k
                        ? "bg-white/[0.12] text-white border-white/25"
                        : "bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-white"
                    }`}
                  >
                    {f.l}
                  </button>
                ))}
              </div>
            </div>

            {filteredMktOrders.length === 0 ? (
              <div className="rounded-2xl bg-[#040712]/60 border border-white/[0.07] p-10 text-center space-y-2">
                <DomainExpertEmblem className="w-7 h-7 mx-auto opacity-80" />
                <div className="text-sm font-semibold text-white">No expert Q&amp;A orders yet</div>
                <p className="text-xs text-slate-400">
                  Paid expert unlocks and atomic {100 - savedFeePct}/{savedFeePct} on-chain splits will be tracked here in real time.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Stacked Expert Split Cards */}
                <div className="md:hidden space-y-3">
                  {filteredMktOrders.map((o) => (
                    <div
                      key={o.id}
                      className="p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{o.agent_name || o.agent_id}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            Buyer: {o.buyer_email || o.buyer_user_id}
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${orderStatusBadgeClass(
                            o.status
                          )}`}
                        >
                          {friendlyOrderStatus(o.status)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] font-mono text-[11px]">
                        <div>
                          <div className="text-[10px] text-slate-400 font-sans">Creator Share</div>
                          <div className="text-emerald-300 font-semibold mt-0.5">
                            {formatBaseUnits(o.creator_share_base)} {o.asset}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-sans">Platform Fee</div>
                          <div className="text-amber-300 font-semibold mt-0.5">
                            {formatBaseUnits(o.platform_fee_base)} {o.asset}
                          </div>
                        </div>
                      </div>

                      <div>
                        {o.payout_status === "direct_paid" ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Paid Directly On-Chain
                          </span>
                        ) : o.payout_status === "paid" ? (
                          <a
                            href={`${explorerTxPrefix}${o.payout_tx_hash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-emerald-300 hover:underline font-mono text-[11px]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Settled ({shortHash(o.payout_tx_hash, 8, 6)})
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : o.status === "confirmed" ? (
                          <div className="flex items-center gap-1.5">
                            <TextInput
                              compact
                              mono
                              value={payoutDrafts[o.id] || ""}
                              onChange={(e) => setPayoutDrafts((p) => ({ ...p, [o.id]: e.target.value }))}
                              placeholder="Payout tx hash..."
                            />
                            <button
                              type="button"
                              disabled={settlingOrderId === o.id}
                              onClick={() => markPayoutPaid(o.id)}
                              className="h-10 px-3.5 rounded-2xl btn-luminous text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                            >
                              Mark Paid
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">Awaiting buyer tx</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-white/[0.08]">
                    <tr>
                      <th className="py-2.5 pr-3">Expert / Buyer</th>
                      <th className="py-2.5 pr-3">Gross</th>
                      <th className="py-2.5 pr-3">Creator / Platform</th>
                      <th className="py-2.5 pr-3">Mode &amp; Status</th>
                      <th className="py-2.5">Creator Payout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filteredMktOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-3.5 pr-3">
                          <div className="font-semibold text-white">{o.agent_name || o.agent_id}</div>
                          <div className="text-slate-400 text-[11px]">
                            Buyer: {o.buyer_email || o.buyer_user_id} · Creator: {o.creator_email || o.creator_user_id}
                          </div>
                        </td>
                        <td className="py-3.5 pr-3 font-mono text-white whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            {o.asset === "SUSD" ? (
                              <SUSDTokenIcon className="w-4 h-4" />
                            ) : (
                              <CKBTokenIcon className="w-4 h-4" />
                            )}
                            {formatBaseUnits(o.total_amount_base)} {o.asset}
                          </span>
                        </td>
                        <td className="py-3.5 pr-3 font-mono whitespace-nowrap">
                          <div className="text-emerald-300">
                            {formatBaseUnits(o.creator_share_base)} {o.asset} ({((10000 - o.fee_bps) / 100).toFixed(0)}%)
                          </div>
                          <div className="text-amber-300/90 text-[11px]">
                            Fee: {formatBaseUnits(o.platform_fee_base)} {o.asset} ({(o.fee_bps / 100).toFixed(0)}%)
                          </div>
                        </td>
                        <td className="py-3.5 pr-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${orderStatusBadgeClass(
                              o.status
                            )}`}
                          >
                            {friendlyOrderStatus(o.status)}
                          </span>
                          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
                            <span>{o.split_mode === "onchain_split" ? "Atomic On-Chain" : "Platform Ledger"}</span>
                            {o.tx_hash && (
                              <a
                                href={`${explorerTxPrefix}${o.tx_hash}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-sky-300 hover:underline inline-flex items-center gap-0.5"
                              >
                                Tx <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 min-w-[250px]">
                          {o.payout_status === "direct_paid" ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Paid Directly On-Chain
                            </span>
                          ) : o.payout_status === "paid" ? (
                            <a
                              href={`${explorerTxPrefix}${o.payout_tx_hash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-emerald-300 hover:underline font-mono text-[11px]"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Settled ({shortHash(o.payout_tx_hash, 8, 6)})
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : o.status === "confirmed" ? (
                            <div className="flex items-center gap-1.5">
                              <TextInput
                                compact
                                mono
                                value={payoutDrafts[o.id] || ""}
                                onChange={(e) => setPayoutDrafts((p) => ({ ...p, [o.id]: e.target.value }))}
                                placeholder="Payout tx hash..."
                              />
                              <button
                                type="button"
                                disabled={settlingOrderId === o.id}
                                onClick={() => markPayoutPaid(o.id)}
                                className="h-9 px-3 rounded-2xl btn-luminous text-white text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
                              >
                                {settlingOrderId === o.id ? "Saving…" : "Mark Paid"}
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-500">Awaiting buyer tx</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 6: ACTIVITY LOG
         =================================================================== */}
      {tab === "audit" && (
        <div className="surface-panel rounded-[28px] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { k: "", l: "All Activity" },
                { k: "users", l: "Accounts" },
                { k: "tiers", l: "Plans" },
                { k: "marketplace", l: "Expert Split" },
                { k: "payments", l: "Payments" },
              ].map((f) => (
                <button
                  key={f.k || "all"}
                  type="button"
                  onClick={() => setAuditGroup(f.k)}
                  className={`h-9 px-3.5 rounded-full text-xs font-medium border transition whitespace-nowrap ${
                    auditGroup === f.k
                      ? "bg-white/[0.12] text-white border-white/25"
                      : "bg-white/[0.04] text-slate-400 border-white/[0.08] hover:text-white"
                  }`}
                >
                  {f.l}
                </button>
              ))}
            </div>
            <div className="w-full sm:w-64">
              <TextInput
                compact
                icon={<Search className="w-3.5 h-3.5" />}
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filter logs by action, user, target..."
              />
            </div>
          </div>

          {filteredAudits.length === 0 ? (
            <div className="rounded-2xl bg-[#040712]/60 border border-white/[0.07] p-10 text-center space-y-2">
              <AdminVaultShieldIcon className="w-7 h-7 mx-auto opacity-80" />
              <div className="text-sm font-semibold text-white">No admin activity recorded yet</div>
              <p className="text-xs text-slate-400">
                Role changes, plan updates, revenue split edits, and manual settlements are logged here for auditability.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              {filteredAudits.map((l) => {
                const meta = AUDIT_ACTION_META[l.action] || {
                  label: l.action.replace(/_/g, " "),
                  tone: "bg-white/[0.08] text-slate-200 border-white/[0.14]",
                  group: "",
                };
                const actor = userLookup[l.actor_user_id];
                const summary = summarizeAuditDetail(l.detail_json);
                return (
                  <div
                    key={l.id}
                    className="p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${meta.tone}`}>
                          {meta.label}
                        </span>
                        <span className="text-slate-300 font-medium">
                          {actor ? actor.email : shortHash(l.actor_user_id, 10, 4)}
                        </span>
                        <span className="text-slate-500 font-mono text-[11px]">
                          → {l.target_type}:{shortHash(l.target_id, 14, 6)}
                        </span>
                      </div>
                      {summary && <div className="text-[11px] text-slate-400 truncate">{summary}</div>}
                    </div>
                    <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                      {formatDateTime(l.created_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatCard({
  icon,
  iconTone,
  label,
  val,
  sub,
}: {
  icon: React.ReactNode;
  iconTone: string;
  label: string;
  val: string | number;
  sub: string;
}) {
  return (
    <SpotlightCard className="rounded-[20px] sm:rounded-[24px] p-3.5 sm:p-5 h-full">
      <div className="h-full flex flex-col justify-between">
        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="text-[11px] sm:text-xs text-slate-400 font-medium leading-tight">{label}</div>
          <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl border flex items-center justify-center shrink-0 ${iconTone}`}>{icon}</div>
        </div>
        <div className="font-display text-lg sm:text-2xl font-bold text-white mt-2 sm:mt-3 tabular-nums truncate">{val}</div>
        <div className="text-[10.5px] sm:text-[11px] text-slate-400 mt-1 sm:mt-1.5 leading-snug sm:leading-relaxed line-clamp-2 sm:line-clamp-none">{sub}</div>
      </div>
    </SpotlightCard>
  );
}

function StatusRow({
  label,
  ok,
  onText,
  offText,
}: {
  label: string;
  ok: boolean;
  onText: string;
  offText: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#040712]/70 border border-white/[0.06]">
      <span className="text-slate-300">{label}</span>
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium border whitespace-nowrap ${
          ok
            ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/25"
            : "bg-white/[0.05] text-slate-400 border-white/[0.1]"
        }`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${ok ? "bg-emerald-400" : "bg-slate-500"}`} />
        {ok ? onText : offText}
      </span>
    </div>
  );
}
