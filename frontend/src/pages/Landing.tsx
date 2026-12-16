import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  MessageCircle,
  Lock,
  Check,
  ChevronDown,
} from "lucide-react";
import { api, formatBaseUnits } from "../lib/api";
import { friendlyTierName } from "../lib/labels";
import type { Agent, Tier } from "../lib/types";
import { NeuralCore } from "../components/NeuralCore";
import { SpotlightCard } from "../components/SpotlightCard";
import {
  SynapseMemoryIcon,
  VoiceWaveIcon,
  SoulAnchorIcon,
  CKBTokenIcon,
  SUSDTokenIcon,
  TierCrestIcon,
  LiveWaveform,
  LivingMemoryEmblem,
  DomainExpertEmblem,
  RevenueSplitIcon,
} from "../components/BrandIcons";
import { CustomSlider } from "../components/ui/FormControls";
import { useAuth } from "../context/AuthContext";

export function Landing() {
  const { user, health } = useAuth();
  const [allAgents, setAllAgents] = useState<Agent[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [filterType, setFilterType] = useState<"" | "memory" | "expert">("");
  const [previewMode, setPreviewMode] = useState<"memory" | "expert">("memory");
  const [heroMood, setHeroMood] = useState<"nostalgic" | "calm" | "warm" | "reflective">("nostalgic");
  const [calcPrice, setCalcPrice] = useState(10);
  const [calcSubs, setCalcSubs] = useState(60);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    api.explore("").then((r) => setAllAgents(r.agents || [])).catch(() => {});
  }, []);

  useEffect(() => {
    api.explore(filterType).then((r) => setAgents(r.agents || [])).catch(() => {});
  }, [filterType]);

  useEffect(() => {
    api.tiers().then((r) => setTiers(r.tiers || [])).catch(() => {});
  }, []);

  // Dynamically pick live featured profiles from the current database so deleted profiles never appear
  const featuredMemory =
    allAgents.find((a) => a.slug === "albert-einstein") ||
    allAgents.find((a) => a.agent_type !== "expert") ||
    allAgents[0] ||
    null;

  const featuredExpert =
    allAgents.find((a) => a.slug === "leonardo-da-vinci") ||
    allAgents.find((a) => a.agent_type === "expert") ||
    allAgents.find((a) => a.id !== featuredMemory?.id) ||
    featuredMemory ||
    null;

  const activePreview = previewMode === "memory" ? featuredMemory : featuredExpert;
  const previewShortName = activePreview
    ? activePreview.full_name.split("—")[0].trim()
    : previewMode === "memory"
    ? "Albert Einstein"
    : "Leonardo da Vinci";
  const previewHue = activePreview?.avatar_hue || (previewMode === "memory" ? "amber" : "violet");
  const previewPriceBadge = activePreview
    ? activePreview.is_paid
      ? `${
          activePreview.price_susd_base > 0
            ? `${formatBaseUnits(activePreview.price_susd_base)} SUSD`
            : `${formatBaseUnits(activePreview.price_ckb_shannons)} CKB`
        } · ${activePreview.access_duration_days}d`
      : "Free"
    : "Free";

  const previewHeaderLeft = activePreview
    ? activePreview.slug === "albert-einstein"
      ? "Memory · Bern 1905"
      : activePreview.slug === "leonardo-da-vinci"
      ? "Codex · Florence 1503"
      : activePreview.agent_type === "expert"
      ? `Playbook · ${activePreview.domain || "Expert"}`
      : activePreview.birth_year
      ? `Memory · Born ${activePreview.birth_year}`
      : "Living Memory"
    : previewMode === "memory"
    ? "Living Memory"
    : "Domain Expert";

  const previewHeaderRight = activePreview
    ? activePreview.slug === "albert-einstein"
      ? "Relativity"
      : activePreview.slug === "leonardo-da-vinci"
      ? "Sfumato & Science"
      : `${activePreview.memory_count} ${activePreview.agent_type === "expert" ? "notes" : "memories"}`
    : "";

  const previewQuote = activePreview
    ? activePreview.slug === "albert-einstein"
      ? "“Imagination is more important than knowledge. The distinction between past, present, and future is only a stubbornly persistent illusion.”"
      : activePreview.slug === "leonardo-da-vinci"
      ? "“Saper vedere — to know how to see is the beginning of all wisdom. Study the science of art, and study the art of science.”"
      : `“${activePreview.tagline || activePreview.bio || "Explore real memories and firsthand knowledge in natural conversation."}”`
    : "“Create a living memory or domain expert profile to preserve stories and wisdom forever.”";

  const previewLinkTo = activePreview ? `/p/${activePreview.slug}` : "/auth";
  const previewCtaLabel = activePreview
    ? activePreview.is_paid && activePreview.free_preview_messages > 0
      ? `Try ${activePreview.free_preview_messages} free questions`
      : `Chat with ${previewShortName}`
    : "Create Your First Profile";

  const ctaHighlightAgent = featuredExpert || featuredMemory;

  const feeBps = health?.default_platform_fee_bps ?? 2000;
  const platformPct = Math.round(feeBps / 100);
  const creatorPct = 100 - platformPct;
  const monthlyGross = calcPrice * calcSubs;
  const monthlyCreator = Math.round((monthlyGross * creatorPct) / 100);
  const monthlyPlatform = monthlyGross - monthlyCreator;

  const faqs = [
    {
      q: "Can I build a paid Domain Expert instead of a personal memory?",
      a: "Yes. Choose Domain Expert, add your playbooks and case studies, set a SUSD or CKB price, and let learners unlock 30-day Q&A after free preview questions.",
    },
    {
      q: `How does the ${creatorPct}/${platformPct} CKB & SUSD revenue split work?`,
      a: `With a linked CKB wallet, payments split atomically in one transaction — ${creatorPct}% straight to you and ${platformPct}% to the platform. Without a wallet, your ${creatorPct}% share accrues in Creator Earnings.`,
    },
    {
      q: "How are private family memories protected?",
      a: "Every story has its own visibility tier (Public, Close Friends, Family Only, or Only Me). Plans with Family Privacy Codes let you lock Family & Close Friends circles behind a private passcode.",
    },
    {
      q: "Is voice playback free to use?",
      a: "Yes — natural browser voice and microphone input are free for everyone. Paid plans add custom voice cloning from a short audio sample.",
    },
  ];

  return (
    <div className="relative overflow-hidden">
      {/* =====================================================================
          1. HERO
         ===================================================================== */}
      <section className="relative min-h-[82vh] flex items-center border-b border-white/[0.07]">
        <div className="absolute inset-0 z-0 pointer-events-none select-none overflow-hidden">
          <img
            src="/art/hero-cosmos.jpg"
            alt=""
            className="w-full h-full object-cover object-center opacity-45 scale-[1.03] mix-blend-lighten"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#03060F]/90 via-[#03060F]/70 to-[#03060F]/35" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#03060F] via-transparent to-[#03060F]/45" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-16 lg:py-20 w-full">
          <div className="grid lg:grid-cols-12 gap-6 sm:gap-12 items-center">
            <div className="lg:col-span-7 space-y-3.5 sm:space-y-6 animate-fade-up">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.05] border border-sky-400/25 backdrop-blur-xl text-[11px] sm:text-xs text-slate-100 max-w-full">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-300" />
                </span>
                <span className="truncate">Living Memories &amp; Paid Experts · CKB</span>
              </div>

              <h1 className="font-display text-[28px] sm:text-6xl lg:text-[60px] font-bold tracking-[-0.03em] text-white leading-[1.08]">
                Preserve a lifetime,
                <br />
                <span className="bg-gradient-to-r from-sky-300 via-indigo-200 to-amber-300 bg-clip-text text-transparent">
                  or share hard-won mastery.
                </span>
              </h1>

              <p className="text-slate-300 text-sm sm:text-lg leading-relaxed max-w-lg font-light">
                Keep a loved one&apos;s stories and voice alive — or turn your expertise into a paid Q&amp;A agent on CKB &amp; SUSD.
              </p>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3.5 pt-0.5">
                <Link
                  to={user ? "/dashboard" : "/auth"}
                  className="h-11 sm:h-12 inline-flex items-center justify-center gap-1.5 sm:gap-2.5 px-4 sm:px-7 rounded-full font-semibold text-xs sm:text-sm text-white btn-luminous whitespace-nowrap"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </Link>
                <a
                  href="#sanctuaries"
                  className="h-11 sm:h-12 inline-flex items-center justify-center gap-1.5 sm:gap-2.5 px-4 sm:px-6 rounded-full font-medium text-xs sm:text-sm bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] text-slate-100 backdrop-blur-xl transition whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300" />
                  <span>Live Profiles</span>
                </a>
              </div>

              <div className="hidden sm:grid sm:grid-cols-4 gap-3 pt-3">
                {[
                  { val: `${creatorPct}% / ${platformPct}%`, label: "Creator Split" },
                  { val: "CKB + SUSD", label: "Atomic Payouts" },
                  { val: "4 Tiers", label: "Privacy Locks" },
                  { val: "Voice + Seal", label: "Human Presence" },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="rounded-2xl bg-white/[0.035] border border-white/[0.08] backdrop-blur-md px-3.5 py-2.5"
                  >
                    <div className="font-display text-sm font-bold text-white">{m.val}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{m.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Interactive Presence Preview Card */}
            <div className="lg:col-span-5 flex justify-center">
              <SpotlightCard
                variant={previewMode === "memory" ? "amber" : "elevated"}
                glowColor={previewMode === "memory" ? "rgba(245, 158, 11, 0.24)" : "rgba(56, 189, 248, 0.24)"}
                className="rounded-[26px] sm:rounded-[32px] p-4 sm:p-6 w-full max-w-[420px] sm:animate-float-slow"
              >
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#040712]/80 border border-white/[0.08] mb-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode("memory");
                      setHeroMood("nostalgic");
                    }}
                    className={`h-8 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition ${
                      previewMode === "memory"
                        ? "bg-amber-400/20 text-amber-200 border border-amber-400/35"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <LivingMemoryEmblem className="w-4 h-4" /> Living Memory
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode("expert");
                      setHeroMood("calm");
                    }}
                    className={`h-8 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition ${
                      previewMode === "expert"
                        ? "bg-sky-500/20 text-sky-200 border border-sky-400/35"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <DomainExpertEmblem className="w-4 h-4" /> Domain Expert
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-2 text-sky-300 font-medium min-w-0 truncate">
                    <LiveWaveform active color={previewMode === "memory" ? "bg-amber-400" : "bg-sky-400"} />
                    <span className="truncate">{previewShortName}</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[11px] text-amber-200 whitespace-nowrap shrink-0">
                    {previewPriceBadge}
                  </span>
                </div>

                <div className="flex justify-center my-1">
                  <div className="sm:hidden">
                    <NeuralCore
                      mood={heroMood}
                      hue={previewHue}
                      state="idle"
                      speedScale={0.65}
                      size={168}
                    />
                  </div>
                  <div className="hidden sm:block">
                    <NeuralCore
                      mood={heroMood}
                      hue={previewHue}
                      state="idle"
                      speedScale={0.65}
                      size={204}
                    />
                  </div>
                </div>

                <div className="rounded-2xl bg-[#040712]/85 border border-white/[0.09] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className={`truncate ${previewMode === "memory" ? "text-amber-300 font-medium" : "text-sky-300 font-medium"}`}>
                      {previewHeaderLeft}
                    </span>
                    {previewHeaderRight && <span className="text-slate-400 shrink-0">{previewHeaderRight}</span>}
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed italic line-clamp-3">
                    {previewQuote}
                  </p>
                </div>

                <div className="hidden sm:flex mt-3.5 items-center gap-1">
                  {(
                    [
                      { k: "nostalgic", l: "Nostalgic" },
                      { k: "calm", l: "Calm" },
                      { k: "warm", l: "Warm" },
                      { k: "reflective", l: "Reflective" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.k}
                      type="button"
                      onClick={() => setHeroMood(m.k)}
                      className={`flex-1 h-8 rounded-xl text-[11px] font-medium transition ${
                        heroMood === m.k
                          ? "bg-white/[0.12] text-white border border-white/20"
                          : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]"
                      }`}
                    >
                      {m.l}
                    </button>
                  ))}
                </div>

                <Link
                  to={previewLinkTo}
                  className="mt-3 w-full h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-sky-200 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <span className="truncate">{previewCtaLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </Link>
              </SpotlightCard>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          2. HOW IT WORKS + 4 CORE CAPABILITIES (#how-it-works)
         ===================================================================== */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-20 scroll-mt-24 space-y-5 sm:space-y-10">
        <div className="text-center max-w-xl mx-auto">
          <div className="text-[11px] sm:text-xs uppercase tracking-[0.2em] text-sky-400 font-semibold">How It Works</div>
          <h2 className="font-display text-2xl sm:text-4xl font-bold text-white mt-1.5 sm:mt-2 tracking-tight [text-wrap:balance]">
            Three steps from stories to living presence
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-3 sm:gap-5">
          {[
            {
              step: "01",
              title: "Capture Stories or Expertise",
              desc: "Add life memories, guided interviews, or real domain playbooks.",
              accent: "text-sky-300 border-sky-400/30 bg-sky-500/10",
            },
            {
              step: "02",
              title: "Tune Voice & Access",
              desc: "Set tone, optional voice clone, family passcodes, or SUSD/CKB pricing.",
              accent: "text-amber-300 border-amber-400/30 bg-amber-500/10",
            },
            {
              step: "03",
              title: `Converse — or Earn ${creatorPct}%`,
              desc: "Share privately with family or publish on Explore with atomic payouts.",
              accent: "text-emerald-300 border-emerald-400/30 bg-emerald-500/10",
            },
          ].map((s) => (
            <SpotlightCard key={s.step} className="rounded-2xl sm:rounded-[26px] p-4 sm:p-6">
              <div className="flex sm:block items-start gap-3 sm:space-y-3">
                <div className={`w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl border font-mono text-xs font-bold inline-flex items-center justify-center ${s.accent}`}>
                  {s.step}
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm sm:text-base font-bold text-white">{s.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed mt-1">{s.desc}</p>
                </div>
              </div>
            </SpotlightCard>
          ))}
        </div>

        {/* Compact 4-Pillar Strip (desktop & tablet) */}
        <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: <SynapseMemoryIcon className="w-6 h-6" />,
              title: "Deep Memory Recall",
              desc: "Surfaces exact stories, eras, and field notes on every turn.",
              glow: "rgba(56,189,248,0.18)",
            },
            {
              icon: <VoiceWaveIcon className="w-6 h-6" />,
              title: "Voice & Living Moods",
              desc: "Clone a familiar voice or use free real-time browser speech.",
              glow: "rgba(245,158,11,0.18)",
            },
            {
              icon: <SoulAnchorIcon className="w-6 h-6" />,
              title: "CKB Authenticity Seal",
              desc: "Verify your archive remains unaltered decades from now.",
              glow: "rgba(52,211,153,0.18)",
            },
            {
              icon: (
                <div className="flex items-center -space-x-1.5">
                  <CKBTokenIcon className="w-6 h-6" />
                  <SUSDTokenIcon className="w-6 h-6" />
                </div>
              ),
              title: `${creatorPct}/${platformPct} Revenue Split`,
              desc: "Paid Q&A splits directly on-chain in one signature.",
              glow: "rgba(167,139,250,0.18)",
            },
          ].map((p) => (
            <SpotlightCard key={p.title} glowColor={p.glow} className="rounded-2xl p-5">
              <div className="space-y-2.5">
                <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.09] flex items-center justify-center">
                  {p.icon}
                </div>
                <div className="font-display text-sm font-bold text-white">{p.title}</div>
                <p className="text-xs text-slate-400 leading-relaxed">{p.desc}</p>
              </div>
            </SpotlightCard>
          ))}
        </div>
      </section>

      {/* =====================================================================
          3. LIVE DIRECTORY (#sanctuaries)
         ===================================================================== */}
      <section id="sanctuaries" className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 sm:pb-20 scroll-mt-24">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 sm:gap-4 mb-5 sm:mb-8">
          <div>
            <div className="text-[11px] sm:text-xs uppercase tracking-[0.2em] text-amber-400 font-semibold">Live Directory</div>
            <h2 className="font-display text-2xl sm:text-4xl font-bold text-white mt-1 sm:mt-1.5">
              Explore Memories &amp; Experts
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { k: "", l: "All Profiles" },
                { k: "memory", l: "Living Memories" },
                { k: "expert", l: "Domain Experts" },
              ] as const
            ).map((f) => (
              <button
                key={f.k || "all"}
                type="button"
                onClick={() => setFilterType(f.k)}
                className={`h-9 px-4 rounded-full text-xs font-medium transition whitespace-nowrap ${
                  filterType === f.k
                    ? "bg-white/[0.14] text-white border border-white/25"
                    : "bg-white/[0.04] text-slate-300 border border-white/[0.09] hover:text-white hover:bg-white/[0.09]"
                }`}
              >
                {f.l}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {agents.map((a) => {
            const isExpert = a.agent_type === "expert";
            const priceLabel = a.is_paid
              ? a.price_susd_base > 0
                ? `${formatBaseUnits(a.price_susd_base)} SUSD`
                : `${formatBaseUnits(a.price_ckb_shannons)} CKB`
              : "Free";
            return (
              <Link key={a.id} to={`/p/${a.slug}`} className="group block">
                <SpotlightCard
                  variant={a.avatar_hue === "amber" ? "amber" : "panel"}
                  glowColor={isExpert ? "rgba(56,189,248,0.24)" : "rgba(245,158,11,0.24)"}
                  className="rounded-[28px] p-6 h-full transition-transform duration-300 group-hover:-translate-y-1"
                >
                  <div className="h-full flex flex-col justify-between">
                    <div>
                      <div className="relative h-44 rounded-2xl overflow-hidden mb-4 border border-white/[0.09] bg-[#040712]">
                        <img
                          src={isExpert ? "/art/sanctuary-chamber.jpg" : "/art/soul-relic-amber.jpg"}
                          alt=""
                          className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-500"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#050814] via-[#050814]/25 to-transparent" />
                        <div className="absolute top-3 left-3 max-w-[56%] px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px] text-slate-100 flex items-center gap-1.5">
                          {isExpert ? (
                            <>
                              <DomainExpertEmblem className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{a.domain || "Domain Expert"}</span>
                            </>
                          ) : (
                            <>
                              <LivingMemoryEmblem className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{a.birth_year ? `Born ${a.birth_year}` : "Living Memory"}</span>
                            </>
                          )}
                        </div>
                        {a.is_paid ? (
                          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-sky-500/30 backdrop-blur-md border border-sky-400/40 text-[11px] text-sky-100 font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                            <RevenueSplitIcon className="w-3.5 h-3.5 shrink-0" /> {priceLabel} · {a.access_duration_days}d
                          </div>
                        ) : a.has_access_code ? (
                          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-amber-500/25 backdrop-blur-md border border-amber-400/35 text-[11px] text-amber-200 inline-flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" /> Family
                          </div>
                        ) : null}
                        <div className="absolute bottom-3 left-3 right-3">
                          <h3 className="font-display text-lg font-bold text-white leading-tight group-hover:text-amber-200 transition">
                            {a.full_name}
                          </h3>
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed line-clamp-2">
                        {a.tagline || a.bio}
                      </p>
                      {a.is_paid && a.free_preview_messages > 0 && (
                        <div className="mt-2 text-[11px] text-sky-300 font-medium">
                          {a.free_preview_messages} free preview {a.free_preview_messages === 1 ? "question" : "questions"}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 pt-4 border-t border-white/[0.08] flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 text-slate-400">
                        {a.anchor_count > 0 ? (
                          <>
                            <SoulAnchorIcon className="w-4 h-4 shrink-0" />
                            <span className="text-emerald-300">Sealed on CKB</span>
                          </>
                        ) : (
                          <>
                            <SynapseMemoryIcon className="w-4 h-4 shrink-0" />
                            <span>
                              {a.memory_count} {isExpert ? "notes" : "memories"}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 text-sky-300 font-semibold group-hover:translate-x-0.5 transition-transform">
                        {isExpert ? "Ask expert" : "Talk now"} <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </SpotlightCard>
              </Link>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          4. CREATOR REVENUE SPLIT CALCULATOR (#creator-economy)
         ===================================================================== */}
      <section id="creator-economy" className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 sm:pb-20 scroll-mt-24">
        <SpotlightCard variant="elevated" glowColor="rgba(56,189,248,0.22)" className="rounded-[26px] sm:rounded-[34px] p-5 sm:p-10">
          <div className="grid lg:grid-cols-12 gap-5 sm:gap-10 items-center">
            <div className="lg:col-span-6 space-y-3 sm:space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-medium">
                <RevenueSplitIcon className="w-4 h-4" /> Creator Revenue Split
              </div>
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-white leading-tight [text-wrap:balance]">
                Earn {creatorPct}% directly from every Q&amp;A pass.
              </h2>
              <p className="hidden sm:block text-sm text-slate-300 leading-relaxed">
                Set your 30-day access price in SUSD or CKB — payouts split automatically on-chain.
              </p>
              <div className="space-y-3 pt-1">
                <CustomSlider
                  label="30-day Expert Pass price"
                  min={1}
                  max={50}
                  suffix=" SUSD"
                  value={calcPrice}
                  onChange={setCalcPrice}
                />
                <CustomSlider
                  label="Active learners / month"
                  min={10}
                  max={300}
                  suffix=" users"
                  value={calcSubs}
                  onChange={setCalcSubs}
                />
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-[28px] bg-[#040712]/85 border border-white/[0.1] p-6 space-y-5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">Monthly Estimate</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200 font-medium whitespace-nowrap">
                    Atomic 1-Tx Split
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
                  <div className="rounded-2xl bg-emerald-500/[0.08] border border-emerald-400/30 p-3.5 sm:p-4">
                    <div className="text-[11px] sm:text-xs text-emerald-200/90">You Keep ({creatorPct}%)</div>
                    <div className="font-mono text-xl sm:text-3xl font-bold text-emerald-300 mt-1 tabular-nums">
                      {monthlyCreator.toLocaleString()} <span className="text-xs sm:text-sm font-normal">SUSD</span>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.09] p-3.5 sm:p-4">
                    <div className="text-[11px] sm:text-xs text-slate-400">Platform ({platformPct}%)</div>
                    <div className="font-mono text-xl sm:text-3xl font-bold text-amber-200 mt-1 tabular-nums">
                      {monthlyPlatform.toLocaleString()} <span className="text-xs sm:text-sm font-normal">SUSD</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-white/[0.08] text-xs">
                  <span className="text-slate-400">
                    Gross ({calcSubs} × {calcPrice} SUSD)
                  </span>
                  <span className="font-mono font-semibold text-white">{monthlyGross.toLocaleString()} SUSD / mo</span>
                </div>

                <Link
                  to={user ? "/dashboard" : "/auth"}
                  className="w-full h-11 px-6 rounded-2xl btn-luminous text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <span>Launch Your Expert</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        </SpotlightCard>
      </section>

      {/* =====================================================================
          5. PRICING (#pricing)
         ===================================================================== */}
      <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 sm:pb-20 scroll-mt-24">
        <div className="text-center max-w-xl mx-auto mb-6 sm:mb-10">
          <div className="text-[11px] sm:text-xs uppercase tracking-[0.2em] text-sky-400 font-semibold">Pricing</div>
          <h2 className="font-display text-2xl sm:text-4xl font-bold text-white mt-1.5 sm:mt-2 [text-wrap:balance]">
            Simple plans in SUSD or CKB
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-4 sm:gap-6">
          {tiers.map((t) => {
            const featured = t.id === "eternal";
            return (
              <SpotlightCard
                key={t.id}
                variant={featured ? "amber" : "panel"}
                glowColor={featured ? "rgba(245,158,11,0.22)" : "rgba(56,189,248,0.18)"}
                className="rounded-[24px] sm:rounded-[30px] p-5 sm:p-7 h-full"
              >
                <div className="h-full flex flex-col justify-between">
                  <div className="space-y-3.5 sm:space-y-5">
                    <div className="flex items-center gap-3">
                      <TierCrestIcon tierId={t.id} className="w-9 h-9 sm:w-10 sm:h-10 shrink-0" />
                      <div>
                        <h3 className="font-display text-lg sm:text-xl font-bold text-white">
                          {friendlyTierName(t.id, t.name)}
                        </h3>
                        {featured && <span className="text-[11px] text-amber-300 font-medium">Most Complete</span>}
                      </div>
                    </div>

                    <p className="hidden sm:block text-xs text-slate-300/90 leading-relaxed min-h-[34px]">{t.description}</p>

                    <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] p-4 min-h-[82px] flex flex-col justify-center">
                      {t.price_susd_base === 0 && t.price_ckb_shannons === 0 ? (
                        <div>
                          <div className="font-display text-2xl font-bold text-white">Free</div>
                          <div className="text-xs text-slate-400 mt-0.5">Forever on Starter</div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="font-mono text-2xl font-bold text-white">
                            {formatBaseUnits(t.price_susd_base)} <span className="text-sm text-amber-300">SUSD</span>
                            <span className="text-xs text-slate-400 font-sans font-normal"> / {t.duration_days}d</span>
                          </div>
                          <div className="font-mono text-xs text-sky-300">
                            or {formatBaseUnits(t.price_ckb_shannons)} CKB
                          </div>
                        </div>
                      )}
                    </div>

                    <ul className="space-y-2 text-xs text-slate-300">
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>
                          {t.max_agents} {t.max_agents === 1 ? "profile" : "profiles"} ·{" "}
                          {t.max_memories.toLocaleString()} entries
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>{t.daily_messages.toLocaleString()} chats / day</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Lock
                          className={`w-4 h-4 shrink-0 ${
                            t.allow_privacy_scopes ? "text-emerald-400" : "text-slate-600 opacity-50"
                          }`}
                        />
                        <span className={t.allow_privacy_scopes ? "text-slate-200" : "text-slate-500"}>
                          {t.allow_privacy_scopes ? "Family privacy codes" : "Public & private only"}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <VoiceWaveIcon className={`w-4 h-4 shrink-0 ${t.allow_voice ? "" : "opacity-30 grayscale"}`} />
                        <span className={t.allow_voice ? "text-slate-200" : "text-slate-500"}>
                          Personal voice cloning
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <SoulAnchorIcon className={`w-4 h-4 shrink-0 ${t.allow_anchor ? "" : "opacity-30 grayscale"}`} />
                        <span className={t.allow_anchor ? "text-slate-200" : "text-slate-500"}>
                          CKB authenticity seal
                        </span>
                      </li>
                    </ul>
                  </div>

                  <Link
                    to={user ? "/billing" : "/auth"}
                    className={`mt-7 w-full h-11 px-6 rounded-2xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition whitespace-nowrap ${
                      featured ? "btn-gold text-[#03050B]" : "btn-luminous text-white"
                    }`}
                  >
                    <span>{t.price_susd_base === 0 ? "Start Free" : `Choose ${friendlyTierName(t.id, t.name)}`}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          6. FAQ (#faq)
         ===================================================================== */}
      <section id="faq" className="max-w-3xl mx-auto px-4 sm:px-6 pb-10 sm:pb-20 scroll-mt-24">
        <div className="text-center mb-5 sm:mb-8">
          <div className="text-[11px] sm:text-xs uppercase tracking-[0.2em] text-amber-400 font-semibold">FAQ</div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">Common questions</h2>
        </div>

        <div className="space-y-2.5">
          {faqs.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={item.q}
                className="surface-panel rounded-2xl overflow-hidden transition-colors hover:border-white/[0.18]"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left"
                >
                  <span className="font-display font-semibold text-sm text-white">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-sky-300 shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs text-slate-300 leading-relaxed border-t border-white/[0.06] pt-3 animate-fade-up">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          7. FINAL CTA
         ===================================================================== */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 sm:pb-20">
        <SpotlightCard
          variant="elevated"
          glowColor="rgba(245,158,11,0.22)"
          className="rounded-[26px] sm:rounded-[32px] p-6 sm:p-11 text-center"
        >
          <div className="space-y-4 sm:space-y-5">
            <h2 className="font-display text-2xl sm:text-4xl font-bold text-white tracking-tight max-w-xl mx-auto [text-wrap:balance]">
              Start your living memory or paid expert today.
            </h2>
            <div className="flex flex-wrap items-center justify-center gap-3.5">
              <Link
                to={user ? "/dashboard" : "/auth"}
                className="h-12 inline-flex items-center justify-center gap-2 px-7 rounded-full font-semibold text-sm text-white btn-luminous whitespace-nowrap"
              >
                <span>Get Started Free</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              {ctaHighlightAgent && (
                <Link
                  to={`/p/${ctaHighlightAgent.slug}`}
                  className="h-12 inline-flex items-center justify-center gap-2 px-6 rounded-full font-medium text-sm bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] text-slate-100 transition whitespace-nowrap"
                >
                  <DomainExpertEmblem className="w-4 h-4" />
                  <span>Ask {ctaHighlightAgent.full_name.split("—")[0].trim()}</span>
                </Link>
              )}
            </div>
          </div>
        </SpotlightCard>
      </section>
    </div>
  );
}
