import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import {
  Plus,
  MessageCircle,
  Settings2,
  Trash2,
  Copy,
  Search,
  X,
} from "lucide-react";
import { api, formatBaseUnits } from "../lib/api";
import { LinkAccountBanner } from "../components/LinkAccountBanner";
import { friendlyTierName, VISIBILITY_LABELS } from "../lib/labels";
import type { Agent, CreatorEarnings } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { NeuralCore } from "../components/NeuralCore";
import { SpotlightCard } from "../components/SpotlightCard";
import {
  CKBTokenIcon,
  DomainExpertEmblem,
  LivingMemoryEmblem,
  RelationshipsBondIcon,
  RevenueSplitIcon,
  SoulAnchorIcon,
  SUSDTokenIcon,
  TierCrestIcon,
  WalletVaultIcon,
} from "../components/BrandIcons";
import { CustomSelect, SwitchToggle, TextArea, TextInput } from "../components/ui/FormControls";
import { useToast } from "../components/ui/Toast";
import { useConfirm } from "../components/ui/ConfirmModal";

const HUE_OPTIONS = [
  { value: "cyan", label: "Serene Blue", dotColor: "#38BDF8" },
  { value: "amber", label: "Nostalgic Amber", dotColor: "#F59E0B" },
  { value: "violet", label: "Reflective Violet", dotColor: "#A78BFA" },
  { value: "emerald", label: "Calm Emerald", dotColor: "#34D399" },
];

export function Dashboard() {
  const { user, usage, health, refresh } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [agents, setAgents] = useState<Agent[]>([]);
  const [earnings, setEarnings] = useState<CreatorEarnings | null>(null);
  const [feeBps, setFeeBps] = useState(health?.default_platform_fee_bps ?? 2000);
  const [filterType, setFilterType] = useState<"" | "memory" | "expert">("");
  const [searchQuery, setSearchQuery] = useState("");

  // Create Profile Modal State
  const [showNew, setShowNew] = useState(false);
  const [agentType, setAgentType] = useState<"memory" | "expert">("memory");
  const [fullName, setFullName] = useState("");
  const [domain, setDomain] = useState("");
  const [birthYear, setBirthYear] = useState("1990");
  const [tagline, setTagline] = useState("");
  const [bio, setBio] = useState("");
  const [hue, setHue] = useState("cyan");
  const [isPaid, setIsPaid] = useState(false);
  const [priceSUSD, setPriceSUSD] = useState("5");
  const [priceCKB, setPriceCKB] = useState("150");
  const [durationDays, setDurationDays] = useState("30");
  const [freePreview, setFreePreview] = useState("2");
  const [creatorWallet, setCreatorWallet] = useState("");
  const [nameErr, setNameErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [agRes, earnRes] = await Promise.all([
      api.myAgents(),
      api.creatorEarnings().catch(() => null),
    ]);
    setAgents(agRes.agents || []);
    if (earnRes) {
      setEarnings(earnRes.earnings);
      setFeeBps(earnRes.default_platform_fee_bps ?? 2000);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  useEffect(() => {
    if (user?.wallet_address && !creatorWallet) {
      setCreatorWallet(user.wallet_address);
    }
  }, [user?.wallet_address]);

  useEffect(() => {
    if (!showNew) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setShowNew(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showNew, busy]);

  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return agents.filter((a) => {
      if (filterType && a.agent_type !== filterType) return false;
      if (!q) return true;
      return (
        a.full_name.toLowerCase().includes(q) ||
        (a.domain || "").toLowerCase().includes(q) ||
        (a.tagline || "").toLowerCase().includes(q)
      );
    });
  }, [agents, filterType, searchQuery]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setNameErr("Please enter a name for this profile");
      return;
    }
    const susdBase = isPaid ? Math.round((parseFloat(priceSUSD) || 0) * 1e8) : 0;
    const ckbBase = isPaid ? Math.round((parseFloat(priceCKB) || 0) * 1e8) : 0;
    if (isPaid && susdBase <= 0 && ckbBase <= 0) {
      toast.error("Enter a price in SUSD or CKB for paid Q&A access.");
      return;
    }
    setNameErr("");
    setBusy(true);
    try {
      const r = await api.createAgent({
        full_name: fullName.trim(),
        agent_type: agentType,
        domain: agentType === "expert" ? domain.trim() : "",
        birth_year: agentType === "memory" ? parseInt(birthYear, 10) || 0 : 0,
        tagline,
        bio,
        avatar_hue: hue,
        visibility: isPaid ? "public" : "unlisted",
        is_paid: isPaid,
        price_susd_base: susdBase,
        price_ckb_shannons: ckbBase,
        access_duration_days: parseInt(durationDays, 10) || 30,
        free_preview_messages: Math.max(0, parseInt(freePreview, 10) || 0),
        creator_wallet: isPaid ? creatorWallet.trim() : "",
      });
      setShowNew(false);
      setFullName("");
      setDomain("");
      setTagline("");
      setBio("");
      setIsPaid(false);
      toast.success(`Created ${agentType === "expert" ? "expert" : "memory"} profile for ${r.agent.full_name}!`);
      await refresh();
      navigate(`/studio/${r.agent.id}`);
    } catch (ex: any) {
      toast.error(ex.message || "Could not create profile");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (a: Agent) => {
    const ok = await confirm({
      title: `Delete "${a.full_name}"?`,
      description:
        "All saved memories, field notes, relationships, and conversations inside this profile will be permanently removed.",
      confirmText: "Delete permanently",
      cancelText: "Keep it",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteAgent(a.id);
      toast.success(`Deleted "${a.full_name}".`);
      await load();
      await refresh();
    } catch (ex: any) {
      toast.error(ex.message || "Could not delete profile");
    }
  };

  const tier = user?.tier;
  const tierId = tier?.id || user?.tier_id || "free";
  const creatorPct = ((10000 - feeBps) / 100).toFixed(0);
  const platformPct = (feeBps / 100).toFixed(0);

  return (
    <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-10 space-y-4 sm:space-y-7">
      {/* Studio Overview Header */}
      <div className="surface-elevated rounded-[24px] sm:rounded-[32px] p-4 sm:p-8 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 sm:gap-6">
        <div className="flex items-center sm:items-start gap-3 sm:gap-4 min-w-0">
          <TierCrestIcon tierId={tierId} className="w-9 h-9 sm:w-12 sm:h-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="hidden sm:block text-xs text-sky-300 font-medium">My Studio</div>
            <div className="flex items-center justify-between sm:block gap-2">
              <h1 className="font-display text-lg sm:text-3xl font-bold text-white sm:mt-0.5 truncate">
                {user?.display_name}
              </h1>
              <span className="sm:hidden px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-200 whitespace-nowrap text-[10px] font-semibold shrink-0">
                {friendlyTierName(tierId, tier?.name)}
              </span>
            </div>
            <div className="hidden sm:flex flex-wrap items-center gap-2 mt-2.5 text-xs">
              <span className="px-3 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-200 whitespace-nowrap font-medium">
                {friendlyTierName(tierId, tier?.name)} Plan
              </span>
              {tier?.allow_privacy_scopes && (
                <span className="px-3 py-0.5 rounded-full bg-violet-500/10 border border-violet-400/25 text-violet-200 whitespace-nowrap">
                  Family Privacy Codes
                </span>
              )}
              {tier?.allow_voice && (
                <span className="px-3 py-0.5 rounded-full bg-sky-500/10 border border-sky-400/25 text-sky-200 whitespace-nowrap">
                  Voice Cloning
                </span>
              )}
              {tier?.allow_anchor && (
                <span className="px-3 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-emerald-200 whitespace-nowrap">
                  CKB Seal
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3 w-full xl:w-auto xl:min-w-[350px] shrink-0">
          <QuotaBox label="Profiles" used={usage?.agents_used || 0} max={tier?.max_agents || 1} />
          <QuotaBox label="Entries" used={usage?.memories_used || 0} max={tier?.max_memories || 50} />
          <QuotaBox label="Chats today" used={usage?.daily_messages_used || 0} max={tier?.daily_messages || 30} />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
          <Link
            to="/billing"
            className="h-9 sm:h-10 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 rounded-full text-xs font-semibold bg-amber-400/10 border border-amber-400/30 text-amber-200 hover:bg-amber-400/20 transition whitespace-nowrap"
          >
            <RevenueSplitIcon className="w-4 h-4" /> Upgrade
          </Link>
          <button
            type="button"
            onClick={() => setShowNew(true)}
            className="h-9 sm:h-10 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 sm:px-5 rounded-full text-xs font-semibold btn-luminous text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> New Profile
          </button>
        </div>
      </div>

      {/* Wallet Quick-Start -> Suggest Linking Email Account */}
      <LinkAccountBanner />

      {/* Creator Revenue Split Strip */}
      {(agents.some((a) => a.agent_type === "expert" || a.is_paid) || (earnings && earnings.total_orders > 0)) && earnings && (
        <div className="surface-panel rounded-[22px] sm:rounded-[28px] p-3.5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-5">
          <div className="flex items-center justify-between sm:justify-start gap-3.5">
            <div className="hidden sm:flex w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-400/25 items-center justify-center shrink-0">
              <WalletVaultIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-sky-300 font-medium">
                Expert Earnings <span className="sm:hidden text-slate-400 font-normal">· {creatorPct}% yours</span>
              </div>
              <div className="hidden sm:block text-sm text-slate-300 mt-0.5">
                You keep <span className="text-white font-semibold">{creatorPct}%</span> of every paid Q&amp;A unlock ·
                Platform {platformPct}%
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3 w-full lg:w-auto lg:min-w-[380px]">
            <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] px-2.5 sm:px-3.5 py-2.5">
              <div className="text-[10.5px] sm:text-[11px] text-slate-400 flex items-center gap-1 whitespace-nowrap">
                <SUSDTokenIcon className="w-3.5 h-3.5 shrink-0" /> Net SUSD
              </div>
              <div className="font-mono text-sm font-bold text-amber-300 mt-1 tabular-nums">
                {formatBaseUnits(earnings.creator_net_susd_base)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] px-2.5 sm:px-3.5 py-2.5">
              <div className="text-[10.5px] sm:text-[11px] text-slate-400 flex items-center gap-1 whitespace-nowrap">
                <CKBTokenIcon className="w-3.5 h-3.5 shrink-0" /> Net CKB
              </div>
              <div className="font-mono text-sm font-bold text-emerald-300 mt-1 tabular-nums">
                {formatBaseUnits(earnings.creator_net_ckb_shannons)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] px-2.5 sm:px-3.5 py-2.5">
              <div className="text-[10.5px] sm:text-[11px] text-slate-400 flex items-center gap-1 whitespace-nowrap">
                <RelationshipsBondIcon className="w-3.5 h-3.5 shrink-0" /> Unlocks
              </div>
              <div className="font-mono text-sm font-bold text-white mt-1 tabular-nums">
                {earnings.total_orders}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      {agents.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { k: "", l: `All (${agents.length})` },
                { k: "memory", l: `Memories (${agents.filter((a) => a.agent_type !== "expert").length})` },
                { k: "expert", l: `Experts (${agents.filter((a) => a.agent_type === "expert").length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.k || "all"}
                type="button"
                onClick={() => setFilterType(f.k)}
                className={`h-9 px-4 rounded-full text-xs font-medium transition whitespace-nowrap ${
                  filterType === f.k
                    ? "bg-white/[0.12] text-white border border-white/25"
                    : "bg-white/[0.04] text-slate-400 border border-white/[0.08] hover:text-white hover:bg-white/[0.08]"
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
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search profiles..."
            />
          </div>
        </div>
      )}

      {/* Profiles Grid */}
      {agents.length === 0 ? (
        <div className="surface-panel rounded-[32px] p-14 text-center space-y-4">
          <div className="flex justify-center">
            <NeuralCore size={160} mood="calm" />
          </div>
          <h3 className="font-display text-2xl font-bold text-white">No profiles in your studio yet</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Create a Living Memory for yourself or a loved one, or launch a Paid Domain Expert to share your firsthand
            craft.
          </p>
          <button
            type="button"
            onClick={() => setShowNew(true)}
            className="h-11 px-6 rounded-full text-sm font-semibold btn-luminous text-white inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" /> Create your first profile
          </button>
        </div>
      ) : filteredAgents.length === 0 ? (
        <div className="surface-panel rounded-[28px] p-10 text-center text-sm text-slate-400">
          No profiles match your filter.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6 items-stretch">
          {filteredAgents.map((a) => {
            const isExpert = a.agent_type === "expert";
            return (
              <SpotlightCard
                key={a.id}
                variant={a.avatar_hue === "amber" ? "amber" : "panel"}
                className="rounded-[22px] sm:rounded-[28px] p-4 sm:p-6 h-full"
              >
                <div className="h-full flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
                        <div className="sm:hidden shrink-0">
                          <NeuralCore hue={a.avatar_hue} mood={a.avatar_hue} size={48} />
                        </div>
                        <div className="hidden sm:block shrink-0">
                          <NeuralCore hue={a.avatar_hue} mood={a.avatar_hue} size={64} />
                        </div>
                        <div className="min-w-0">
                          <h3
                            title={a.full_name}
                            className="font-display text-base sm:text-lg font-bold text-white leading-snug line-clamp-2"
                          >
                            {a.full_name}
                          </h3>
                          <div className="text-[11px] sm:text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                isExpert
                                  ? "bg-sky-500/15 border-sky-400/30 text-sky-200"
                                  : "bg-amber-500/15 border-amber-400/30 text-amber-200"
                              }`}
                            >
                              {isExpert ? <DomainExpertEmblem className="w-3 h-3" /> : <LivingMemoryEmblem className="w-3 h-3" />}
                              {isExpert ? a.domain || "Domain Expert" : "Living Memory"}
                            </span>
                            <span>
                              {a.memory_count} {isExpert ? "notes" : "memories"} · {VISIBILITY_LABELS[a.visibility] || a.visibility}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(`${window.location.origin}/p/${a.slug}`);
                            toast.success(`Copied invite link for ${a.full_name}!`);
                          }}
                          className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 transition"
                          title="Copy share link"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(a)}
                          className="p-1.5 sm:p-2 rounded-xl text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 transition"
                          title="Delete profile"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {(a.tagline || a.bio) && (
                      <p className="text-xs text-slate-300/90 mt-2.5 sm:mt-4 leading-relaxed line-clamp-2 sm:min-h-[36px]">
                        {a.tagline || a.bio}
                      </p>
                    )}

                    {(a.is_paid || a.anchor_count > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2.5 sm:mt-3.5 sm:min-h-[26px]">
                        {a.is_paid && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/25 px-2.5 py-0.5 rounded-full">
                            <RevenueSplitIcon className="w-3.5 h-3.5" />
                            {a.price_susd_base > 0
                              ? `${formatBaseUnits(a.price_susd_base)} SUSD`
                              : `${formatBaseUnits(a.price_ckb_shannons)} CKB`}
                            {" · "}
                            {a.subscriber_count} active
                          </span>
                        )}
                        {a.anchor_count > 0 && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 px-2.5 py-0.5 rounded-full">
                            <SoulAnchorIcon className="w-3.5 h-3.5" /> Sealed ({a.anchor_count})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:gap-2.5 mt-3.5 sm:mt-5 pt-3 sm:pt-4 border-t border-white/[0.08]">
                    <Link
                      to={`/studio/${a.id}`}
                      className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium bg-white/[0.05] border border-white/[0.1] text-slate-200 hover:bg-white/[0.1] transition whitespace-nowrap"
                    >
                      <Settings2 className="w-3.5 h-3.5 text-sky-400" />
                      Open Studio
                    </Link>
                    <Link
                      to={`/p/${a.slug}`}
                      className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold btn-luminous text-white whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Talk / Voice
                    </Link>
                  </div>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      )}

      {/* Create New Profile Portal Modal */}
      {showNew &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-up"
            onClick={() => !busy && setShowNew(false)}
          >
            <div
              className="w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto surface-elevated rounded-t-[28px] sm:rounded-[32px] p-5 sm:p-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-8 border border-white/[0.14] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)] space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sm:hidden w-10 h-1 rounded-full bg-white/20 mx-auto -mt-1" />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-sky-300 font-medium">New Studio Profile</div>
                  <h2 className="font-display text-2xl font-bold text-white mt-0.5">Create a Memory or Expert</h2>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShowNew(false)}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-slate-400 hover:text-white transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Visual Profile Type Picker */}
              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setAgentType("memory");
                    setIsPaid(false);
                    setHue("amber");
                  }}
                  className={`p-4 rounded-2xl border text-left transition ${
                    agentType === "memory"
                      ? "bg-amber-400/15 border-amber-400/45 shadow-[0_0_24px_-8px_rgba(245,158,11,0.35)]"
                      : "bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.07]"
                  }`}
                >
                  <div className="flex items-center gap-2 text-amber-200 font-display font-bold text-sm">
                    <LivingMemoryEmblem className="w-4 h-4" /> Living Memory
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Preserve life stories, loved ones, family access codes &amp; personal voice.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAgentType("expert");
                    setIsPaid(true);
                    setHue("cyan");
                  }}
                  className={`p-4 rounded-2xl border text-left transition ${
                    agentType === "expert"
                      ? "bg-sky-500/15 border-sky-400/45 shadow-[0_0_24px_-8px_rgba(56,189,248,0.35)]"
                      : "bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.07]"
                  }`}
                >
                  <div className="flex items-center gap-2 text-sky-200 font-display font-bold text-sm">
                    <DomainExpertEmblem className="w-4 h-4" /> Domain Expert
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Share firsthand field mastery &amp; earn {creatorPct}% directly on CKB/SUSD.
                  </p>
                </button>
              </div>

              <form noValidate onSubmit={create} className="grid md:grid-cols-2 gap-4">
                <TextInput
                  label={agentType === "expert" ? "Expert display name *" : "Full name *"}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setNameErr("");
                  }}
                  error={nameErr}
                  placeholder={agentType === "expert" ? "e.g. Dr. Elena Park — Product Strategy" : "e.g. Clara Sterling"}
                />

                {agentType === "expert" ? (
                  <TextInput
                    label="Field / Specialty"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="e.g. Go Systems, Legal, Culinary"
                  />
                ) : (
                  <TextInput
                    label="Birth year"
                    type="number"
                    value={birthYear}
                    onChange={(e) => setBirthYear(e.target.value)}
                    placeholder="1990"
                  />
                )}

                <CustomSelect label="Signature aura" value={hue} options={HUE_OPTIONS} onChange={setHue} />

                <TextInput
                  label="Short tagline"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder={
                    agentType === "expert"
                      ? "15 years shipping resilient systems..."
                      : "A line that captures their spirit..."
                  }
                />

                <div className="md:col-span-2">
                  <TextArea
                    label={agentType === "expert" ? "Track record & background" : "Life story overview"}
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder={
                      agentType === "expert"
                        ? "Real-world experience, specialties, and what visitors should ask..."
                        : "Hometown, passions, personality, and what matters most..."
                    }
                  />
                </div>

                {/* Monetization & Creator Revenue Split */}
                <div className="md:col-span-2 rounded-2xl bg-[#040712]/75 border border-white/[0.08] p-4 space-y-4">
                  <SwitchToggle
                    checked={isPaid}
                    onChange={setIsPaid}
                    label="Enable paid Q&A access (CKB & SUSD split)"
                    description={`Split: ${creatorPct}% to you · ${platformPct}% platform fee.`}
                  />
                  {isPaid && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/[0.06]">
                      <TextInput
                        label="Price (SUSD)"
                        type="number"
                        compact
                        mono
                        value={priceSUSD}
                        onChange={(e) => setPriceSUSD(e.target.value)}
                      />
                      <TextInput
                        label="Price (CKB)"
                        type="number"
                        compact
                        mono
                        value={priceCKB}
                        onChange={(e) => setPriceCKB(e.target.value)}
                      />
                      <TextInput
                        label="Duration (days)"
                        type="number"
                        compact
                        mono
                        value={durationDays}
                        onChange={(e) => setDurationDays(e.target.value)}
                      />
                      <TextInput
                        label="Free previews"
                        type="number"
                        compact
                        mono
                        value={freePreview}
                        onChange={(e) => setFreePreview(e.target.value)}
                      />
                      <div className="col-span-2 sm:col-span-4">
                        <TextInput
                          label="Creator CKB payout wallet (ckt1...)"
                          compact
                          mono
                          value={creatorWallet}
                          onChange={(e) => setCreatorWallet(e.target.value)}
                          placeholder={`ckt1... (optional — receives ${creatorPct}% directly on-chain)`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="md:col-span-2 flex items-center justify-end gap-3 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowNew(false)}
                    className="h-10 px-5 rounded-full text-xs font-medium bg-white/[0.05] border border-white/[0.1] text-slate-300 hover:text-white hover:bg-white/[0.1] transition"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={busy}
                    className="h-10 px-6 rounded-full text-xs font-semibold btn-luminous text-white disabled:opacity-50"
                  >
                    {busy ? "Creating..." : agentType === "expert" ? "Create & Add Expertise" : "Create & Add Memories"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

function QuotaBox({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
  return (
    <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] px-2.5 sm:px-3.5 py-2.5 sm:py-3">
      <div className="text-[10.5px] sm:text-[11px] text-slate-400 whitespace-nowrap">{label}</div>
      <div className="font-mono text-xs sm:text-[13px] font-bold text-white mt-0.5 tabular-nums whitespace-nowrap">
        {used.toLocaleString()}{" "}
        <span className="text-[10.5px] sm:text-xs text-slate-500 font-normal">/ {max.toLocaleString()}</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-800/90 mt-2 overflow-hidden">
        <div
          className={`h-full rounded-full ${pct > 85 ? "bg-rose-400" : "bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-300"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
