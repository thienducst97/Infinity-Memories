import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ccc } from "@ckb-ccc/connector-react";
import {
  Plus,
  Trash2,
  MessageCircle,
  Upload,
  ExternalLink,
  Copy,
  X,
  ArrowLeft,
  Download,
  Search,
  Pencil,
  Check,
  MicOff,
  Lock,
  RefreshCw,
} from "lucide-react";
import { api, formatBaseUnits } from "../lib/api";
import { CATEGORY_LABELS, MOOD_LABELS, SCOPE_LABELS } from "../lib/labels";
import { verifyAnchorIndependent } from "../lib/ckb";
import type { Agent, CreatorEarnings, Memory, MemoryAnchor, Relationship } from "../lib/types";
import { MemoryConstellation } from "../components/MemoryConstellation";
import { NeuralCore } from "../components/NeuralCore";
import {
  CKBTokenIcon,
  DomainExpertEmblem,
  LivingMemoryEmblem,
  MoodAuraIcon,
  RelationshipsBondIcon,
  RevenueSplitIcon,
  SoulAnchorIcon,
  SoulProfileIcon,
  SUSDTokenIcon,
  SynapseMemoryIcon,
  VoiceMicOrbIcon,
  VoiceWaveIcon,
  WalletVaultIcon,
} from "../components/BrandIcons";
import { CustomSelect, CustomSlider, SwitchToggle, TextArea, TextInput } from "../components/ui/FormControls";
import { useToast } from "../components/ui/Toast";
import { useConfirm } from "../components/ui/ConfirmModal";
import { useAuth } from "../context/AuthContext";

type Tab = "memories" | "interview" | "soul" | "monetization" | "relationships" | "voice_anchor";

const PROFILE_TYPE_OPTIONS = [
  { value: "memory" as const, label: "Living Memory", description: "Personal stories & family archive", dotColor: "#F59E0B" },
  { value: "expert" as const, label: "Domain Expert", description: "Professional expertise & paid Q&A", dotColor: "#38BDF8" },
];

const HUE_OPTIONS = [
  { value: "cyan", label: "Serene Blue", dotColor: "#38BDF8" },
  { value: "amber", label: "Nostalgic Amber", dotColor: "#F59E0B" },
  { value: "violet", label: "Reflective Violet", dotColor: "#A78BFA" },
  { value: "emerald", label: "Calm Emerald", dotColor: "#34D399" },
];

const MEMORY_SCOPE_OPTIONS = [
  { value: "public" as const, label: "Everyone (Public)", dotColor: "#38BDF8" },
  { value: "friends" as const, label: "Close Friends", dotColor: "#A78BFA" },
  { value: "family" as const, label: "Family Only", dotColor: "#F59E0B" },
  { value: "private" as const, label: "Only Me", dotColor: "#94A3B8" },
];

const REL_SCOPE_OPTIONS = [
  { value: "family" as const, label: "Group: Family", dotColor: "#F59E0B" },
  { value: "friends" as const, label: "Group: Close Friends", dotColor: "#A78BFA" },
  { value: "public" as const, label: "Group: Public", dotColor: "#38BDF8" },
];

const EXPERT_REL_SCOPE_OPTIONS = [
  { value: "family" as const, label: "Group: Core Team", dotColor: "#F59E0B" },
  { value: "friends" as const, label: "Group: Collaborators & Peers", dotColor: "#A78BFA" },
  { value: "public" as const, label: "Group: Public Audience", dotColor: "#38BDF8" },
];

const VISIBILITY_OPTIONS = [
  { value: "private" as const, label: "Private (Only me)" },
  { value: "unlisted" as const, label: "Anyone with link" },
  { value: "public" as const, label: "Public on Explore" },
];

export function MemoryStudio() {
  const { id } = useParams<{ id: string }>();
  const { user, health } = useAuth();
  const { signerInfo } = ccc.useCcc();
  const toast = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useState<Tab>("memories");
  const [agent, setAgent] = useState<Agent | null>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [rels, setRels] = useState<Relationship[]>([]);
  const [anchors, setAnchors] = useState<MemoryAnchor[]>([]);
  const [earnings, setEarnings] = useState<CreatorEarnings | null>(null);
  const [viewMode, setViewMode] = useState<"timeline" | "constellation">("constellation");
  const [selectedMem, setSelectedMem] = useState<Memory | null>(null);

  // Memory Search, Filter & Inline Edit
  const [memSearch, setMemSearch] = useState("");
  const [memScopeFilter, setMemScopeFilter] = useState<"" | "public" | "friends" | "family" | "private">("");
  const [editingMem, setEditingMem] = useState<Memory | null>(null);

  // Add Memory Form
  const [memContent, setMemContent] = useState("");
  const [memTitle, setMemTitle] = useState("");
  const [memTimeframe, setMemTimeframe] = useState("");
  const [memScope, setMemScope] = useState<"public" | "friends" | "family" | "private">("public");
  const [memErr, setMemErr] = useState("");
  const [bulkMode, setBulkMode] = useState(false);

  // Guided Interview
  const [chapter, setChapter] = useState("childhood");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [answerErr, setAnswerErr] = useState("");
  const [interviewScope, setInterviewScope] = useState<"public" | "friends" | "family" | "private">("public");

  // Voice Dictation (shared for Add Memory & Interview)
  const [dictatingTarget, setDictatingTarget] = useState<"memory" | "interview" | null>(null);
  const recogRef = useRef<any>(null);

  // Relationships
  const [relName, setRelName] = useState("");
  const [relNameErr, setRelNameErr] = useState("");
  const [relType, setRelType] = useState("Family");
  const [relAddressAs, setRelAddressAs] = useState("");
  const [relNotes, setRelNotes] = useState("");
  const [relScope, setRelScope] = useState<"public" | "friends" | "family">("family");

  // Voice & CKB Seal
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [voiceName, setVoiceName] = useState("");
  const [verifyRes, setVerifyRes] = useState<Record<string, string>>({});

  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    if (!id) return;
    const [a, m, r, anc, earn] = await Promise.all([
      api.getAgent(id),
      api.listMemories(id),
      api.listRelationships(id),
      api.listAnchors(id),
      api.creatorEarnings().catch(() => null),
    ]);
    setAgent(a.agent);
    setMemories(m.memories || []);
    setRels(r.relationships || []);
    setAnchors(anc.anchors || []);
    if (earn) setEarnings(earn.earnings);
    if (a.agent.agent_type === "expert") {
      if (chapter === "childhood") setChapter("frameworks");
      if (relType === "Family") setRelType("Collaborator");
      if (relScope === "family") setRelScope("friends");
    }
  };

  useEffect(() => {
    loadAll().catch((e) => setLoadErr(e.message));
    return () => {
      try {
        recogRef.current?.stop();
      } catch {}
    };
  }, [id]);

  const filteredMemories = useMemo(() => {
    const q = memSearch.trim().toLowerCase();
    return memories.filter((m) => {
      if (memScopeFilter && m.privacy_scope !== memScopeFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.raw_content.toLowerCase().includes(q) ||
        (m.timeframe || "").toLowerCase().includes(q) ||
        (m.category || "").toLowerCase().includes(q)
      );
    });
  }, [memories, memSearch, memScopeFilter]);

  const toggleDictation = (target: "memory" | "interview") => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      toast.info("Voice dictation requires Chrome or Edge.");
      return;
    }
    if (dictatingTarget === target && recogRef.current) {
      recogRef.current.stop();
      setDictatingTarget(null);
      return;
    }
    try {
      recogRef.current?.stop();
    } catch {}

    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    const baseText = (target === "memory" ? memContent : answer).trim();
    rec.onstart = () => setDictatingTarget(target);
    rec.onresult = (ev: any) => {
      let spoken = "";
      for (let i = 0; i < ev.results.length; i++) {
        spoken += ev.results[i]?.[0]?.transcript || "";
      }
      const next = [baseText, spoken.trim()].filter(Boolean).join(" ");
      if (target === "memory") {
        setMemContent(next);
        setMemErr("");
      } else {
        setAnswer(next);
        setAnswerErr("");
      }
    };
    rec.onerror = () => setDictatingTarget(null);
    rec.onend = () => setDictatingTarget(null);
    recogRef.current = rec;
    rec.start();
  };

  const addMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    if (!memContent.trim()) {
      setMemErr("Please write or dictate content before saving");
      return;
    }
    setMemErr("");
    setBusy(true);
    try {
      if (bulkMode) {
        const res = await api.bulkMemories(id, {
          text: memContent,
          privacy_scope: memScope,
          category: agent?.agent_type === "expert" ? "knowledge" : "anecdote",
        });
        toast.success(`Saved ${res.created} new entries to your archive!`);
      } else {
        await api.createMemory(id, {
          title: memTitle,
          timeframe: memTimeframe,
          raw_content: memContent,
          privacy_scope: memScope,
          category: agent?.agent_type === "expert" ? "knowledge" : "anecdote",
        });
        toast.success(agent?.agent_type === "expert" ? "Field note saved!" : "Memory saved!");
      }
      setMemContent("");
      setMemTitle("");
      setMemTimeframe("");
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const saveEditedMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agent || !editingMem) return;
    if (!editingMem.raw_content.trim()) {
      toast.error("Content cannot be empty");
      return;
    }
    setBusy(true);
    try {
      const r = await api.updateMemory(agent.id, editingMem.id, editingMem);
      setEditingMem(null);
      if (selectedMem?.id === r.memory.id) setSelectedMem(r.memory);
      toast.success("Updated entry!");
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message || "Could not update entry");
    } finally {
      setBusy(false);
    }
  };

  const removeMemory = async (m: Memory) => {
    if (!agent) return;
    const ok = await confirm({
      title: "Delete this entry?",
      description: `Are you sure you want to remove "${m.title}" from this archive?`,
      confirmText: "Delete",
      cancelText: "Keep it",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteMemory(agent.id, m.id);
      if (selectedMem?.id === m.id) setSelectedMem(null);
      if (editingMem?.id === m.id) setEditingMem(null);
      toast.success("Entry removed.");
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message);
    }
  };

  const exportVault = async () => {
    if (!agent) return;
    try {
      const data = await api.exportAgent(agent.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${agent.slug || agent.id}-vault.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Exported archive backup (.json)!");
    } catch (ex: any) {
      toast.error(ex.message || "Could not export archive");
    }
  };

  const fetchQuestion = async (ch = chapter) => {
    if (!id) return;
    setBusy(true);
    try {
      const r = await api.interviewQuestion(id, ch);
      setQuestion(r.question);
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const saveInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    if (!answer.trim()) {
      setAnswerErr("Share a few lines before saving");
      return;
    }
    setAnswerErr("");
    setBusy(true);
    try {
      await api.createMemory(id, {
        category: chapter,
        raw_content: question ? `Question: ${question}\nResponse: ${answer}` : answer,
        privacy_scope: interviewScope,
        importance: 8,
      });
      setAnswer("");
      toast.success("Saved to your archive!");
      await loadAll();
      await fetchQuestion(chapter);
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const saveSoul = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !agent) return;
    setBusy(true);
    try {
      const r = await api.updateAgent(id, agent);
      setAgent(r.agent);
      toast.success("Saved profile settings!");
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const fillConnectedWallet = async () => {
    if (!agent) return;
    if (signerInfo?.signer) {
      try {
        const addr = await signerInfo.signer.getRecommendedAddress();
        setAgent({ ...agent, creator_wallet: addr });
        toast.success("Filled from connected CKB wallet!");
        return;
      } catch {}
    }
    if (user?.wallet_address) {
      setAgent({ ...agent, creator_wallet: user.wallet_address });
      toast.success("Filled from linked account wallet!");
      return;
    }
    toast.info("Connect your CKB wallet in the top bar first.");
  };

  const addRel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    if (!relName.trim()) {
      setRelNameErr("Please enter a person's name");
      return;
    }
    setRelNameErr("");
    setBusy(true);
    try {
      await api.createRelationship(id, {
        person_name: relName.trim(),
        relation_type: relType,
        address_as: relAddressAs,
        notes: relNotes,
        access_scope: relScope,
      });
      setRelName("");
      setRelAddressAs("");
      setRelNotes("");
      await loadAll();
      toast.success("Saved person!");
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const removeRel = async (r: Relationship) => {
    if (!agent) return;
    const ok = await confirm({
      title: `Remove "${r.person_name}"?`,
      description: "Notes and how this profile addresses this person will be removed.",
      confirmText: "Remove",
      cancelText: "Keep",
      danger: true,
    });
    if (!ok) return;
    await api.deleteRelationship(agent.id, r.id);
    toast.success("Removed.");
    await loadAll();
  };

  const uploadVoiceClone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !voiceFile) {
      toast.error("Please select an audio recording sample first.");
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("sample", voiceFile);
      fd.append("voice_name", voiceName || `${agent?.full_name}'s Voice`);
      await api.cloneVoice(id, fd);
      setVoiceFile(null);
      setVoiceName("");
      toast.success("Personal voice saved successfully!");
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const anchorOnCKB = async () => {
    if (!id) return;
    setBusy(true);
    try {
      await api.createAnchor(id);
      toast.success("Archive originality sealed permanently on CKB!");
      await loadAll();
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const runBrowserVerify = async (anc: MemoryAnchor) => {
    setVerifyRes((p) => ({ ...p, [anc.id]: "Checking original seal directly on CKB..." }));
    try {
      const r = await verifyAnchorIndependent(anc.sha256_hash, anc.tx_hash);
      setVerifyRes((p) => ({
        ...p,
        [anc.id]: r.match
          ? "Verified: This archive is completely authentic and unaltered."
          : "Seal transaction is still confirming — check again in a moment.",
      }));
    } catch (ex: any) {
      setVerifyRes((p) => ({ ...p, [anc.id]: "Could not verify right now: " + ex.message }));
    }
  };

  if (!agent) {
    return <div className="py-24 text-center text-slate-400 text-sm">{loadErr || "Opening Studio..."}</div>;
  }

  const shareUrl = `${window.location.origin}/p/${agent.slug}`;
  const isExpert = agent.agent_type === "expert";
  const canUsePrivacyScopes = Boolean(
    user?.tier?.allow_privacy_scopes || user?.role === "admin" || user?.role === "super_admin"
  );
  const writableScopeOptions = canUsePrivacyScopes
    ? MEMORY_SCOPE_OPTIONS
    : MEMORY_SCOPE_OPTIONS.filter((o) => o.value === "public" || o.value === "private");
  const feeBps = agent.platform_fee_bps ?? health?.default_platform_fee_bps ?? 2000;
  const creatorPct = ((10000 - feeBps) / 100).toFixed(0);
  const platformPct = (feeBps / 100).toFixed(0);
  const agentOrders = (earnings?.recent_orders || []).filter((o) => o.agent_id === agent.id);

  const generatePrivacyCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let suffix = "";
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    const prefix = isExpert ? "CIRCLE" : "FAMILY";
    setAgent({ ...agent, access_code: `${prefix}-${suffix}` });
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-3.5 sm:py-8 space-y-3.5 sm:space-y-6">
      {/* Breadcrumb */}
      <div>
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-sky-300 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to My Studio
        </Link>
      </div>

      {/* Studio Header Card */}
      <div className="surface-elevated rounded-[24px] sm:rounded-[30px] p-4 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-5">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="sm:hidden shrink-0">
            <NeuralCore hue={agent.avatar_hue} mood={agent.avatar_hue} size={48} />
          </div>
          <div className="hidden sm:block shrink-0">
            <NeuralCore hue={agent.avatar_hue} mood={agent.avatar_hue} size={64} />
          </div>
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs text-sky-300 font-medium">
              {isExpert ? <DomainExpertEmblem className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <LivingMemoryEmblem className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
              <span className="truncate">{isExpert ? `Expert · ${agent.domain || "Specialist"}` : "Memory Studio"}</span>
            </div>
            <h1 className="font-display text-lg sm:text-3xl font-bold text-white mt-0.5 line-clamp-1 sm:truncate">{agent.full_name}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] sm:text-xs text-slate-400">
              <span>
                {memories.length} {isExpert ? "notes" : "memories"}
              </span>
              <span>·</span>
              {agent.is_paid ? (
                <span className="text-amber-300">
                  {agent.price_susd_base > 0
                    ? `${formatBaseUnits(agent.price_susd_base)} SUSD`
                    : `${formatBaseUnits(agent.price_ckb_shannons)} CKB`}{" "}
                  · {creatorPct}% yours
                </span>
              ) : (
                <span>
                  {rels.length} {isExpert ? "key people" : "loved ones"}
                </span>
              )}
              {agent.access_code && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-amber-200/90">
                    <Lock className="w-3 h-3" /> Privacy code active
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(shareUrl);
              toast.success("Copied invite link to clipboard!");
            }}
            className="h-9 sm:h-10 w-9 sm:w-auto sm:px-4 inline-flex items-center justify-center gap-1.5 rounded-full text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-slate-200 transition whitespace-nowrap shrink-0"
            title="Copy invite link"
          >
            <Copy className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden sm:inline">Copy Link</span>
          </button>
          <button
            type="button"
            onClick={exportVault}
            className="h-9 sm:h-10 w-9 sm:w-auto sm:px-4 inline-flex items-center justify-center gap-1.5 rounded-full text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-slate-200 transition whitespace-nowrap shrink-0"
            title="Export JSON archive"
          >
            <Download className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Export JSON</span>
          </button>
          <Link
            to={`/p/${agent.slug}`}
            className="flex-1 sm:flex-initial h-9 sm:h-10 inline-flex items-center justify-center gap-2 px-4 sm:px-5 rounded-full text-xs font-semibold btn-luminous text-white whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" /> {isExpert ? "Chat / Voice" : "Talk / Live Voice"}
          </Link>
        </div>
      </div>

      {/* Tabs — Horizontal snap-scroll pill rail on mobile, wrap on desktop */}
      <div className="flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap gap-1.5 p-1.5 rounded-2xl surface-panel w-full md:w-fit">
        {[
          { k: "memories", label: isExpert ? "Knowledge Base" : "Memories", icon: <SynapseMemoryIcon className="w-4 h-4" /> },
          { k: "interview", label: isExpert ? "Guided Extraction" : "Guided Interview", icon: <LivingMemoryEmblem className="w-4 h-4" /> },
          { k: "soul", label: isExpert ? "Profile & Tone" : "Personality & Profile", icon: <SoulProfileIcon className="w-4 h-4" /> },
          { k: "monetization", label: "Pricing & Split", icon: <RevenueSplitIcon className="w-4 h-4" /> },
          { k: "relationships", label: isExpert ? "Key People" : "Family & Friends", icon: <RelationshipsBondIcon className="w-4 h-4" /> },
          { k: "voice_anchor", label: "Voice & CKB Seal", icon: <SoulAnchorIcon className="w-4 h-4" /> },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => {
              setTab(t.k as Tab);
              if (t.k === "interview" && !question) fetchQuestion(chapter);
            }}
            className={`h-9 inline-flex items-center gap-2 px-4 rounded-xl text-xs font-medium whitespace-nowrap transition ${
              tab === t.k ? "bg-white/[0.12] text-white shadow-sm" : "text-slate-400 hover:text-white"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* ===================================================================
          TAB 1: MEMORIES / KNOWLEDGE BASE
         =================================================================== */}
      {tab === "memories" && (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left Composer */}
          <form noValidate onSubmit={addMemory} className="lg:col-span-4 surface-panel rounded-[26px] p-5 space-y-3.5 h-fit">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-white">
                {isExpert ? "Add a field note" : "Add a memory"}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleDictation("memory")}
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-full text-[11px] font-medium border transition ${
                    dictatingTarget === "memory"
                      ? "bg-rose-500/20 border-rose-400 text-rose-200 animate-pulse"
                      : "bg-white/[0.04] border-white/[0.1] text-sky-300 hover:bg-white/[0.09]"
                  }`}
                  title="Dictate with microphone"
                >
                  {dictatingTarget === "memory" ? <MicOff className="w-3 h-3" /> : <VoiceMicOrbIcon className="w-3.5 h-3.5" />}
                  <span>{dictatingTarget === "memory" ? "Stop" : "Speak"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBulkMode(!bulkMode)}
                  className="text-xs text-sky-300 hover:underline whitespace-nowrap"
                >
                  {bulkMode ? "Single" : "Bulk"}
                </button>
              </div>
            </div>

            {!bulkMode && (
              <>
                <TextInput
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                  placeholder="Title (leave blank to auto-title)"
                />
                <TextInput
                  value={memTimeframe}
                  onChange={(e) => setMemTimeframe(e.target.value)}
                  placeholder={isExpert ? "Context (e.g. Playbook, 2023 Case Study)" : "Timeframe (e.g. 1998, College Summer)"}
                />
              </>
            )}

            <TextArea
              rows={bulkMode ? 8 : 5}
              showCount
              value={memContent}
              onChange={(e) => {
                setMemContent(e.target.value);
                setMemErr("");
              }}
              error={memErr}
              placeholder={
                bulkMode
                  ? "Paste multiple entries separated by a blank line..."
                  : isExpert
                  ? "Record a framework, case study, war story, or decision rule..."
                  : "Share a cherished story, life lesson, or letter for loved ones..."
              }
            />

            <CustomSelect
              label="Who can access this?"
              value={
                !canUsePrivacyScopes && (memScope === "family" || memScope === "friends") ? "public" : memScope
              }
              options={writableScopeOptions}
              onChange={setMemScope}
            />
            {!canUsePrivacyScopes && (
              <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2 px-1">
                <span>Family &amp; Close Friends locks require a paid plan.</span>
                <Link to="/billing" className="text-amber-300 hover:underline shrink-0 font-medium">
                  Upgrade
                </Link>
              </div>
            )}

            <button
              disabled={busy}
              className="w-full h-11 rounded-2xl font-semibold text-sm btn-luminous text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {busy ? "Saving..." : isExpert ? "Save Field Note" : "Save Memory"}
            </button>
          </form>

          {/* Right Explorer */}
          <div className="lg:col-span-8 space-y-4">
            {/* Search, Scope Filter & View Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <div className="w-full sm:w-56">
                  <TextInput
                    compact
                    icon={<Search className="w-3.5 h-3.5" />}
                    value={memSearch}
                    onChange={(e) => setMemSearch(e.target.value)}
                    placeholder={isExpert ? "Search field notes..." : "Search memories..."}
                  />
                </div>
                <CustomSelect
                  compact
                  value={memScopeFilter}
                  options={[
                    { value: "" as const, label: "All Audiences" },
                    ...MEMORY_SCOPE_OPTIONS,
                  ]}
                  onChange={setMemScopeFilter}
                  className="w-40"
                />
              </div>

              <div className="inline-flex rounded-full bg-white/[0.04] border border-white/[0.08] p-1 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode("constellation")}
                  className={`h-7 px-3.5 rounded-full transition ${
                    viewMode === "constellation" ? "bg-sky-500/20 text-sky-200" : "text-slate-400 hover:text-white"
                  }`}
                >
                  Star Sky
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("timeline")}
                  className={`h-7 px-3.5 rounded-full transition ${
                    viewMode === "timeline" ? "bg-sky-500/20 text-sky-200" : "text-slate-400 hover:text-white"
                  }`}
                >
                  List ({filteredMemories.length})
                </button>
              </div>
            </div>

            {viewMode === "constellation" && (
              <MemoryConstellation
                memories={filteredMemories}
                selectedId={selectedMem?.id}
                isExpert={isExpert}
                onSelect={(m) => {
                  setSelectedMem(m);
                  setEditingMem(null);
                }}
              />
            )}

            {/* Inline Edit Form (works from either Star Sky or List View) */}
            {editingMem && (
              <form
                noValidate
                onSubmit={saveEditedMemory}
                className="surface-elevated rounded-[24px] p-5 space-y-3.5 border border-sky-400/35 animate-fade-up"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-sky-300">Editing Entry</span>
                  <button
                    type="button"
                    onClick={() => setEditingMem(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <TextInput
                      compact
                      label="Title"
                      value={editingMem.title}
                      onChange={(e) => setEditingMem({ ...editingMem, title: e.target.value })}
                    />
                  </div>
                  <TextInput
                    compact
                    label="Timeframe / Context"
                    value={editingMem.timeframe}
                    onChange={(e) => setEditingMem({ ...editingMem, timeframe: e.target.value })}
                  />
                </div>
                <TextArea
                  rows={4}
                  value={editingMem.raw_content}
                  onChange={(e) => setEditingMem({ ...editingMem, raw_content: e.target.value })}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CustomSelect
                    compact
                    value={editingMem.privacy_scope}
                    options={
                      canUsePrivacyScopes
                        ? MEMORY_SCOPE_OPTIONS
                        : MEMORY_SCOPE_OPTIONS.filter(
                            (o) => o.value === "public" || o.value === "private" || o.value === editingMem.privacy_scope
                          )
                    }
                    onChange={(v) => setEditingMem({ ...editingMem, privacy_scope: v })}
                    className="w-48"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingMem(null)}
                      className="h-9 px-4 rounded-full text-xs bg-white/[0.05] border border-white/[0.1] text-slate-300 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={busy}
                      className="h-9 px-5 rounded-full text-xs font-semibold btn-luminous text-white inline-flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" /> Save Changes
                    </button>
                  </div>
                </div>
              </form>
            )}

            {selectedMem && viewMode === "constellation" && editingMem?.id !== selectedMem.id && (
              <div className="surface-amber rounded-[24px] p-5 space-y-2.5 animate-fade-up">
                <div className="flex justify-between items-start gap-3">
                  <div>
                    <h4 className="font-display font-bold text-white">{selectedMem.title}</h4>
                    <div className="text-xs text-amber-200 mt-1 flex flex-wrap items-center gap-1.5">
                      <MoodAuraIcon mood={selectedMem.emotional_tone} className="w-3.5 h-3.5" />
                      <span>{CATEGORY_LABELS[selectedMem.category] || "Archive"}</span>
                      {selectedMem.timeframe && <span>· {selectedMem.timeframe}</span>}
                      <span>· {MOOD_LABELS[selectedMem.emotional_tone] || "Calm"}</span>
                      <span>· {SCOPE_LABELS[selectedMem.privacy_scope] || selectedMem.privacy_scope}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingMem({ ...selectedMem })}
                      className="p-1.5 rounded-xl text-slate-300 hover:text-sky-300 hover:bg-sky-500/10 transition"
                      title="Edit entry"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeMemory(selectedMem)}
                      className="p-1.5 rounded-xl text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition"
                      title="Delete entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">{selectedMem.raw_content}</p>
              </div>
            )}

            {viewMode === "timeline" && (
              <div className="space-y-3">
                {filteredMemories.length === 0 ? (
                  <div className="surface-panel rounded-2xl p-10 text-center text-xs text-slate-400">
                    No entries match your filter.
                  </div>
                ) : (
                  filteredMemories.map((m) => (
                    <div key={m.id} className="surface-panel rounded-2xl p-5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display font-semibold text-white">{m.title}</div>
                          <div className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
                            <MoodAuraIcon mood={m.emotional_tone} className="w-3.5 h-3.5" />
                            <span className="text-amber-300">{m.timeframe || "Entry"}</span> ·{" "}
                            <span>{CATEGORY_LABELS[m.category] || "Archive"}</span> ·{" "}
                            <span>{MOOD_LABELS[m.emotional_tone] || "Calm"}</span> ·{" "}
                            <span className="text-sky-300">{SCOPE_LABELS[m.privacy_scope] || m.privacy_scope}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingMem({ ...m })}
                            className="p-1.5 rounded-xl text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 transition"
                            title="Edit entry"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeMemory(m)}
                            className="p-1.5 rounded-xl text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 transition"
                            title="Delete entry"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">{m.raw_content}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 2: GUIDED INTERVIEW / EXTRACTION
         =================================================================== */}
      {tab === "interview" && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 surface-elevated rounded-[30px] p-7 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs text-amber-300 font-medium">
                  {isExpert ? "Capture firsthand expertise" : "Chapter by chapter"}
                </div>
                <h2 className="font-display text-2xl font-bold text-white mt-1">
                  {isExpert ? "Guided Knowledge Extraction" : "Guided Life Interview"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => toggleDictation("interview")}
                className={`h-9 inline-flex items-center gap-1.5 px-4 rounded-full text-xs font-medium border transition ${
                  dictatingTarget === "interview"
                    ? "bg-rose-500/20 border-rose-400 text-rose-200 animate-pulse"
                    : "bg-white/[0.05] border-white/[0.12] text-sky-200 hover:bg-white/[0.1]"
                }`}
              >
                {dictatingTarget === "interview" ? <MicOff className="w-3.5 h-3.5" /> : <VoiceMicOrbIcon className="w-4 h-4" />}
                <span>{dictatingTarget === "interview" ? "Stop Dictation" : "Speak Answer"}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {(isExpert
                ? [
                    { k: "frameworks", l: "Mental Models" },
                    { k: "cases", l: "Real Case Studies" },
                    { k: "mistakes", l: "Costly Pitfalls" },
                    { k: "playbooks", l: "Action Playbooks" },
                    { k: "insights", l: "Contrarian Insights" },
                  ]
                : [
                    { k: "childhood", l: "Childhood" },
                    { k: "family", l: "Family" },
                    { k: "love", l: "Love & Friendship" },
                    { k: "career", l: "Work & Passion" },
                    { k: "wisdom", l: "Advice for Tomorrow" },
                  ]
              ).map((c) => (
                <button
                  key={c.k}
                  type="button"
                  onClick={() => {
                    setChapter(c.k);
                    fetchQuestion(c.k);
                  }}
                  className={`h-8 px-3.5 rounded-full text-xs font-medium border transition ${
                    chapter === c.k
                      ? "bg-amber-400/15 border-amber-400/40 text-amber-200"
                      : "bg-white/[0.04] border-white/[0.08] text-slate-300 hover:text-white"
                  }`}
                >
                  {c.l}
                </button>
              ))}
            </div>

            <div className="p-6 rounded-2xl bg-[#040712]/85 border border-sky-400/25">
              <div className="text-xs text-sky-300 mb-2">Prompt for you:</div>
              <div className="text-lg text-white font-medium leading-relaxed">
                {question || "Choose a topic above to receive a thoughtful question..."}
              </div>
            </div>

            <form noValidate onSubmit={saveInterview} className="space-y-4">
              <TextArea
                rows={5}
                showCount
                value={answer}
                onChange={(e) => {
                  setAnswer(e.target.value);
                  setAnswerErr("");
                }}
                error={answerErr}
                placeholder={
                  dictatingTarget === "interview"
                    ? "Listening... speak naturally"
                    : isExpert
                    ? "Walk through concrete trade-offs, steps, and real outcomes..."
                    : "Tell it naturally, as if sharing with someone you love..."
                }
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <CustomSelect
                  compact
                  value={
                    !canUsePrivacyScopes && (interviewScope === "family" || interviewScope === "friends")
                      ? "public"
                      : interviewScope
                  }
                  options={writableScopeOptions}
                  onChange={setInterviewScope}
                  className="w-52"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fetchQuestion(chapter)}
                    className="h-9 inline-flex items-center justify-center px-4 rounded-full text-xs bg-white/[0.05] border border-white/[0.1] text-slate-300 hover:text-white whitespace-nowrap"
                  >
                    Another question
                  </button>
                  <button
                    disabled={busy}
                    className="h-9 inline-flex items-center justify-center px-5 rounded-full text-xs font-semibold btn-luminous text-white whitespace-nowrap"
                  >
                    Save &amp; Next Question
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="hidden lg:block lg:col-span-4 surface-panel rounded-[30px] p-6 space-y-4 text-xs">
            <div>
              <div className="text-sky-300 font-medium">
                {isExpert ? "Extraction Guide" : "Storytelling Tips"}
              </div>
              <h3 className="font-display text-base font-bold text-white mt-1">
                {isExpert ? "Make answers immediately actionable" : "Bring memories to life"}
              </h3>
            </div>
            <ul className="space-y-2.5 text-slate-300/90 leading-relaxed">
              {isExpert ? (
                <>
                  <li className="p-3 rounded-2xl bg-[#040712]/70 border border-white/[0.06]">
                    Include exact thresholds, numbers, or rules of thumb you rely on in production.
                  </li>
                  <li className="p-3 rounded-2xl bg-[#040712]/70 border border-white/[0.06]">
                    Mention what failed before you found the right approach — learners remember trade-offs best.
                  </li>
                  <li className="p-3 rounded-2xl bg-[#040712]/70 border border-white/[0.06]">
                    Use <strong className="text-sky-200">Speak Answer</strong> to dictate naturally, then save straight into your knowledge base.
                  </li>
                </>
              ) : (
                <>
                  <li className="p-3 rounded-2xl bg-[#040712]/70 border border-white/[0.06]">
                    Share small sensory details — sounds, weather, favorite foods, or exact phrases you used.
                  </li>
                  <li className="p-3 rounded-2xl bg-[#040712]/70 border border-white/[0.06]">
                    Name the people involved so the profile recognizes loved ones naturally in conversation.
                  </li>
                  <li className="p-3 rounded-2xl bg-[#040712]/70 border border-white/[0.06]">
                    Use <strong className="text-sky-200">Speak Answer</strong> to talk out loud as if recording a voice letter.
                  </li>
                </>
              )}
            </ul>
            <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between text-slate-400">
              <span>{isExpert ? "Saved field notes" : "Saved stories"}</span>
              <span className="font-mono font-bold text-white tabular-nums">{memories.length}</span>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 3: PROFILE, PERSONALITY & TONE
         =================================================================== */}
      {tab === "soul" && (
        <form noValidate onSubmit={saveSoul} className="surface-panel rounded-[30px] p-7 space-y-5">
          <div className="grid md:grid-cols-2 gap-4">
            <TextInput
              label="Display name"
              value={agent.full_name}
              onChange={(e) => setAgent({ ...agent, full_name: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <CustomSelect
                label="Who can visit"
                value={agent.visibility}
                options={VISIBILITY_OPTIONS}
                onChange={(v) => setAgent({ ...agent, visibility: v })}
              />
              <CustomSelect
                label="Signature aura"
                value={agent.avatar_hue || "cyan"}
                options={HUE_OPTIONS}
                onChange={(v) => setAgent({ ...agent, avatar_hue: v })}
              />
            </div>

            <TextInput
              label="Short tagline"
              value={agent.tagline || ""}
              onChange={(e) => setAgent({ ...agent, tagline: e.target.value })}
              placeholder="A crisp one-line introduction..."
            />

            <div className="grid sm:grid-cols-2 gap-3">
              {isExpert ? (
                <TextInput
                  label="Field / Specialty"
                  value={agent.domain || ""}
                  onChange={(e) => setAgent({ ...agent, domain: e.target.value })}
                  placeholder="e.g. Distributed Systems"
                />
              ) : (
                <TextInput
                  label="Birth year"
                  type="number"
                  value={agent.birth_year || ""}
                  onChange={(e) => setAgent({ ...agent, birth_year: parseInt(e.target.value, 10) || 0 })}
                  placeholder="1954"
                />
              )}
              {canUsePrivacyScopes ? (
                <div className="space-y-1.5">
                  <div className="flex items-end gap-1.5">
                    <div className="flex-1 min-w-0">
                      <TextInput
                        label={isExpert ? "Inner-circle access code" : "Family / Private code"}
                        icon={<Lock className="w-3.5 h-3.5 text-amber-300" />}
                        mono
                        value={agent.access_code || ""}
                        onChange={(e) => setAgent({ ...agent, access_code: e.target.value })}
                        placeholder="e.g. OUR-FAMILY-CODE"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={generatePrivacyCode}
                      className="h-11 px-3 rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-slate-300 hover:text-white transition shrink-0 inline-flex items-center justify-center"
                      title="Generate a private access code"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    {agent.access_code && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(agent.access_code || "");
                          toast.success("Copied private access code!");
                        }}
                        className="h-11 px-3 rounded-2xl bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-amber-200 transition shrink-0 inline-flex items-center justify-center"
                        title="Copy private access code"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 px-1 leading-relaxed">
                    {agent.access_code
                      ? "Locked: visitors picking Family or Close Friends must enter this code."
                      : "Optional: add a code to lock Family & Close Friends memories."}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-slate-300">
                    {isExpert ? "Inner-circle access code" : "Family / Private code"}
                  </div>
                  <div className="min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-[#040712]/70 border border-white/[0.08] flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-slate-400 truncate">
                      <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="truncate">Included on paid plans</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {agent.access_code && (
                        <button
                          type="button"
                          onClick={() => setAgent({ ...agent, access_code: "" })}
                          className="text-[11px] text-slate-400 hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                      <Link to="/billing" className="text-[11px] font-semibold text-amber-300 hover:underline">
                        Upgrade
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-2">
              <TextArea
                label={isExpert ? "Track record & bio" : "Life story overview"}
                rows={3}
                value={agent.bio || ""}
                onChange={(e) => setAgent({ ...agent, bio: e.target.value })}
              />
            </div>

            <div className="md:col-span-2">
              <TextArea
                label="Way of speaking"
                rows={2}
                value={agent.soul_dna.speech_style}
                onChange={(e) => setAgent({ ...agent, soul_dna: { ...agent.soul_dna, speech_style: e.target.value } })}
                placeholder="e.g. Warm, unrushed, fond of everyday metaphors..."
              />
            </div>

            <TextInput
              label="Personality traits (comma-separated)"
              value={(agent.soul_dna.personality_traits || []).join(", ")}
              onChange={(e) =>
                setAgent({
                  ...agent,
                  soul_dna: {
                    ...agent.soul_dna,
                    personality_traits: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                  },
                })
              }
            />

            <TextInput
              label="Familiar phrases (comma-separated)"
              value={(agent.soul_dna.catchphrases || []).join(", ")}
              onChange={(e) =>
                setAgent({
                  ...agent,
                  soul_dna: {
                    ...agent.soul_dna,
                    catchphrases: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                  },
                })
              }
            />

            <TextArea
              label={isExpert ? "Guiding philosophy" : "Worldview & life philosophy"}
              rows={2}
              value={agent.soul_dna.worldview}
              onChange={(e) => setAgent({ ...agent, soul_dna: { ...agent.soul_dna, worldview: e.target.value } })}
            />

            <TextArea
              label="Boundaries & guardrails"
              rows={2}
              value={agent.soul_dna.boundaries || ""}
              onChange={(e) => setAgent({ ...agent, soul_dna: { ...agent.soul_dna, boundaries: e.target.value } })}
              placeholder="What this profile should never invent or say..."
            />
          </div>

          <div className="grid sm:grid-cols-3 gap-4 pt-2">
            <CustomSlider
              label="Warmth"
              value={agent.soul_dna.warmth_level}
              onChange={(v) => setAgent({ ...agent, soul_dna: { ...agent.soul_dna, warmth_level: v } })}
            />
            <CustomSlider
              label="Humor"
              value={agent.soul_dna.humor_level}
              onChange={(v) => setAgent({ ...agent, soul_dna: { ...agent.soul_dna, humor_level: v } })}
            />
            <CustomSlider
              label="Formality"
              value={agent.soul_dna.formality}
              onChange={(v) => setAgent({ ...agent, soul_dna: { ...agent.soul_dna, formality: v } })}
            />
          </div>

          <div className="flex justify-end pt-2">
            <button disabled={busy} className="h-10 px-6 rounded-full font-semibold text-sm btn-luminous text-white">
              {busy ? "Saving..." : "Save Profile Changes"}
            </button>
          </div>
        </form>
      )}

      {/* ===================================================================
          TAB 4: PRICING & REVENUE SPLIT
         =================================================================== */}
      {tab === "monetization" && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form noValidate onSubmit={saveSoul} className="lg:col-span-7 surface-panel rounded-[30px] p-7 space-y-5">
            <div>
              <div className="text-xs text-amber-300 font-medium">Creator Monetization</div>
              <h2 className="font-display text-xl font-bold text-white mt-0.5">
                Profile Mode, Paid Q&amp;A &amp; Revenue Split
              </h2>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <CustomSelect
                label="Profile type"
                value={agent.agent_type || "memory"}
                options={PROFILE_TYPE_OPTIONS}
                onChange={(v) => setAgent({ ...agent, agent_type: v })}
              />
              <TextInput
                label="Field / Specialty"
                value={agent.domain || ""}
                onChange={(e) => setAgent({ ...agent, domain: e.target.value })}
                placeholder="e.g. Go Architecture, Legal Advisory, Culinary"
              />
            </div>

            <div className="rounded-2xl bg-[#040712]/75 border border-white/[0.08] p-4 space-y-4">
              <SwitchToggle
                checked={agent.is_paid}
                onChange={(v) => setAgent({ ...agent, is_paid: v })}
                label="Charge for full Q&A access (CKB & SUSD)"
                description={`Visitors enjoy free preview questions first, then unlock full access. Split: ${creatorPct}% to you · ${platformPct}% platform.`}
              />

              {agent.is_paid && (
                <div className="grid sm:grid-cols-2 gap-3.5 pt-3 border-t border-white/[0.06]">
                  <TextInput
                    label="Price in SUSD"
                    type="number"
                    mono
                    value={agent.price_susd_base / 1e8}
                    onChange={(e) =>
                      setAgent({ ...agent, price_susd_base: Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 1e8)) })
                    }
                  />
                  <TextInput
                    label="Price in CKB"
                    type="number"
                    mono
                    value={agent.price_ckb_shannons / 1e8}
                    onChange={(e) =>
                      setAgent({ ...agent, price_ckb_shannons: Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 1e8)) })
                    }
                  />
                  <TextInput
                    label="Pass duration (days)"
                    type="number"
                    mono
                    value={agent.access_duration_days}
                    onChange={(e) => setAgent({ ...agent, access_duration_days: Math.max(1, parseInt(e.target.value, 10) || 30) })}
                  />
                  <TextInput
                    label="Free preview questions"
                    type="number"
                    mono
                    value={agent.free_preview_messages}
                    onChange={(e) => setAgent({ ...agent, free_preview_messages: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                  />
                  <div className="sm:col-span-2 space-y-2">
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <TextInput
                          label="Creator CKB payout address (ckt1...)"
                          mono
                          value={agent.creator_wallet || ""}
                          onChange={(e) => setAgent({ ...agent, creator_wallet: e.target.value })}
                          placeholder="ckt1..."
                        />
                      </div>
                      <button
                        type="button"
                        onClick={fillConnectedWallet}
                        className="h-11 px-4 rounded-2xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                      >
                        <WalletVaultIcon className="w-3.5 h-3.5" /> Use Wallet
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Add a CKB Testnet address to receive your {creatorPct}% share atomically in one buyer transaction.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button disabled={busy} className="h-10 px-6 rounded-full font-semibold text-sm btn-luminous text-white">
                {busy ? "Saving..." : "Save Pricing & Split"}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 space-y-5">
            <div className="surface-elevated rounded-[28px] p-6 space-y-4">
              <div className="text-xs text-sky-300 font-medium">Live Split Preview</div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-[#040712]/80 border border-emerald-400/25 p-3.5 space-y-1.5">
                  <div className="text-slate-400">Your Share ({creatorPct}%)</div>
                  <div className="font-mono text-base font-bold text-emerald-300 flex items-center gap-1.5">
                    <SUSDTokenIcon className="w-4 h-4 shrink-0" />
                    {formatBaseUnits(Math.round(agent.price_susd_base * ((10000 - feeBps) / 10000)))} SUSD
                  </div>
                  <div className="font-mono text-[11px] text-slate-300 flex items-center gap-1.5">
                    <CKBTokenIcon className="w-3.5 h-3.5 shrink-0" />
                    {formatBaseUnits(Math.round(agent.price_ckb_shannons * ((10000 - feeBps) / 10000)))} CKB
                  </div>
                </div>
                <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] p-3.5 space-y-1.5">
                  <div className="text-slate-400">Platform Fee ({platformPct}%)</div>
                  <div className="font-mono text-base font-bold text-amber-200 flex items-center gap-1.5">
                    <SUSDTokenIcon className="w-4 h-4 shrink-0" />
                    {formatBaseUnits(Math.round(agent.price_susd_base * (feeBps / 10000)))} SUSD
                  </div>
                  <div className="font-mono text-[11px] text-slate-300 flex items-center gap-1.5">
                    <CKBTokenIcon className="w-3.5 h-3.5 shrink-0" />
                    {formatBaseUnits(Math.round(agent.price_ckb_shannons * (feeBps / 10000)))} CKB
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                SUSD splits atomically on-chain whenever a valid CKB wallet is set. CKB splits atomically when both
                outputs are at least 61 CKB; smaller amounts credit automatically to your Earnings ledger.
              </p>
            </div>

            <div className="surface-panel rounded-[28px] p-6 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Recent Paid Unlocks</span>
                <span className="text-slate-400">{agentOrders.length} orders</span>
              </div>
              {agentOrders.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  No paid unlocks for this profile yet. Set visibility to Public on Explore so learners can discover it.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {agentOrders.map((o) => (
                    <div
                      key={o.id}
                      className="p-3 rounded-2xl bg-[#040712]/80 border border-white/[0.07] text-xs flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-slate-200 font-medium">{o.buyer_email || "Learner"}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Your share:{" "}
                          <span className="text-emerald-300 font-mono">
                            {formatBaseUnits(o.creator_share_base)} {o.asset}
                          </span>
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] border border-white/10 bg-white/[0.04] text-slate-300">
                        {o.payout_status === "direct_paid"
                          ? "Direct On-Chain"
                          : o.payout_status === "paid"
                          ? "Paid Out"
                          : "Ledger Pending"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 5: RELATIONSHIPS / KEY PEOPLE
         =================================================================== */}
      {tab === "relationships" && (
        <div className="grid md:grid-cols-12 gap-6">
          <form noValidate onSubmit={addRel} className="md:col-span-5 surface-panel rounded-[26px] p-5 space-y-3.5 h-fit">
            <h3 className="font-display font-bold text-white">
              {isExpert ? "Add a mentor, peer, or collaborator" : "Add a family member or friend"}
            </h3>
            <TextInput
              value={relName}
              onChange={(e) => {
                setRelName(e.target.value);
                setRelNameErr("");
              }}
              error={relNameErr}
              placeholder={isExpert ? "Name (e.g. Sarah Chen)" : "Name (e.g. Maya)"}
            />
            <TextInput
              value={relType}
              onChange={(e) => setRelType(e.target.value)}
              placeholder={isExpert ? "Role (Co-founder, Mentor, Client...)" : "Relationship (Daughter, Partner, Friend...)"}
            />
            <TextInput
              value={relAddressAs}
              onChange={(e) => setRelAddressAs(e.target.value)}
              placeholder={isExpert ? "How to refer to them" : "How you address them (e.g. Calls her Little Cloud)"}
            />
            <TextArea
              rows={2}
              value={relNotes}
              onChange={(e) => setRelNotes(e.target.value)}
              placeholder="Shared context or special notes..."
            />
            <CustomSelect
              value={relScope}
              options={isExpert ? EXPERT_REL_SCOPE_OPTIONS : REL_SCOPE_OPTIONS}
              onChange={setRelScope}
            />
            <button className="w-full h-11 rounded-2xl btn-luminous text-white font-semibold text-sm">
              Save Person
            </button>
          </form>

          <div className="md:col-span-7 space-y-3">
            {rels.length === 0 ? (
              <div className="surface-panel rounded-[26px] p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center mx-auto">
                  <RelationshipsBondIcon className="w-6 h-6" />
                </div>
                <div className="font-display font-bold text-white">
                  {isExpert ? "No key people added yet" : "No family or friends added yet"}
                </div>
                <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                  {isExpert
                    ? "Add mentors, co-founders, or notable collaborators so your expert profile recalls them accurately in conversation."
                    : "Add loved ones, nicknames, and how you address each person so conversations feel deeply personal and familiar."}
                </p>
              </div>
            ) : (
              rels.map((r) => (
                <div key={r.id} className="surface-panel rounded-2xl p-5 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-display font-semibold text-white">
                      {r.person_name} <span className="text-xs text-amber-300 font-normal">({r.relation_type})</span>
                    </div>
                    {r.address_as && <div className="text-xs text-sky-300 mt-1">{r.address_as}</div>}
                    {r.notes && <p className="text-xs text-slate-400 mt-1 leading-relaxed">{r.notes}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRel(r)}
                    className="p-1.5 rounded-xl text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 shrink-0"
                    title="Remove"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 6: VOICE & CKB ETERNAL SEAL
         =================================================================== */}
      {tab === "voice_anchor" && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="surface-panel rounded-[30px] p-6 space-y-4">
            <div className="flex items-center gap-2 text-amber-300 text-xs font-medium">
              <VoiceWaveIcon className="w-5 h-5" /> Personal Voice
            </div>
            <h3 className="font-display text-xl font-bold text-white">Preserve a familiar voice</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Upload a short recording (30s–2min) to clone a personal voice for Live Voice Calls. Natural browser voice
              also works automatically for free.
            </p>
            {agent.voice_name && (
              <div className="p-3.5 rounded-2xl bg-[#040712]/80 border border-sky-400/25 text-xs text-sky-200">
                Active voice: <strong>{agent.voice_name}</strong>
              </div>
            )}

            <form noValidate onSubmit={uploadVoiceClone} className="space-y-3.5">
              <TextInput
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder="Voice label (e.g. Grandpa Arthur)"
              />
              <div className="relative">
                <label className="flex items-center justify-center gap-2.5 p-5 rounded-2xl border border-dashed border-white/15 hover:border-sky-400/50 bg-[#040712]/60 cursor-pointer text-xs text-slate-300 transition">
                  <Upload className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="truncate">
                    {voiceFile
                      ? `${voiceFile.name} (${(voiceFile.size / 1024 / 1024).toFixed(2)} MB)`
                      : "Choose a voice recording (.mp3 / .wav / .webm)"}
                  </span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => setVoiceFile(e.target.files?.[0] || null)}
                  />
                </label>
                {voiceFile && (
                  <button
                    type="button"
                    onClick={() => setVoiceFile(null)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-white/10 text-slate-300 hover:text-white"
                    aria-label="Clear file"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                disabled={busy || !voiceFile}
                className="w-full h-11 rounded-2xl btn-luminous text-white font-semibold text-sm disabled:opacity-40"
              >
                Upload &amp; Save Voice
              </button>
            </form>
          </div>

          <div className="surface-panel rounded-[30px] p-6 space-y-4">
            <div className="flex items-center gap-2 text-emerald-300 text-xs font-medium">
              <SoulAnchorIcon className="w-5 h-5" /> Originality Seal on CKB
            </div>
            <h3 className="font-display text-xl font-bold text-white">Seal your archive permanently</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Write a tamper-proof fingerprint for all {memories.length} entries onto Nervos CKB so anyone decades from
              now can verify your archive remains unaltered.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={anchorOnCKB}
              className="w-full h-11 rounded-2xl bg-gradient-to-r from-emerald-400 to-sky-400 text-slate-950 font-semibold text-sm hover:brightness-110 transition"
            >
              {busy ? "Sealing on CKB..." : "Seal Archive on CKB"}
            </button>

            <div className="space-y-2.5 pt-2">
              {anchors.length === 0 ? (
                <div className="p-4 rounded-2xl bg-[#040712]/60 border border-white/[0.06] text-xs text-slate-500 text-center">
                  No CKB originality seals recorded for this profile yet.
                </div>
              ) : (
                anchors.map((anc) => (
                  <div
                    key={anc.id}
                    className="p-3.5 rounded-2xl bg-[#040712]/80 border border-white/[0.08] text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-300 font-medium">{anc.memory_count} sealed entries</span>
                      <a
                        href={`${health?.ckb_explorer_tx || "https://testnet.explorer.nervos.org/transaction/"}${anc.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                      >
                        View proof <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => runBrowserVerify(anc)}
                      className="text-xs text-amber-300 hover:underline"
                    >
                      Verify originality now
                    </button>
                    {verifyRes[anc.id] && <div className="text-xs text-emerald-200">{verifyRes[anc.id]}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
