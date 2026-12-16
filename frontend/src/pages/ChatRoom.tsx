import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams, Link } from "react-router-dom";
import {
  MicOff,
  Volume2,
  VolumeX,
  UserCheck,
  Settings2,
  ArrowRight,
  Lock,
  CheckCircle2,
  X,
  Copy,
  Square,
  Info,
} from "lucide-react";
import { api, formatBaseUnits, speakText, stopSpeaking, streamChat } from "../lib/api";
import { CATEGORY_LABELS, MOOD_LABELS, SCOPE_LABELS } from "../lib/labels";
import type {
  Agent,
  AgentAccessStatus,
  ChatMessage,
  MemoryAnchor,
  RecalledRef,
  Session,
} from "../lib/types";
import { NeuralCore } from "../components/NeuralCore";
import {
  ChatSendSparkIcon,
  DomainExpertEmblem,
  LiveVoiceCallIcon,
  LiveWaveform,
  LivingMemoryEmblem,
  MoodAuraIcon,
  RevenueSplitIcon,
  SoulAnchorIcon,
  SynapseMemoryIcon,
  VoiceMicOrbIcon,
} from "../components/BrandIcons";
import { LiveVoiceOverlay } from "../components/LiveVoiceOverlay";
import { PaymentStepperModal } from "../components/PaymentStepperModal";
import { CustomSelect, TextInput } from "../components/ui/FormControls";
import { useToast } from "../components/ui/Toast";
import { useAuth } from "../context/AuthContext";

function formatClock(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function ChatRoom() {
  const { slug } = useParams<{ slug: string }>();
  const { user, health } = useAuth();
  const toast = useToast();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [anchors, setAnchors] = useState<MemoryAnchor[]>([]);
  const [access, setAccess] = useState<AgentAccessStatus | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [mood, setMood] = useState("calm");
  const [coreState, setCoreState] = useState<"idle" | "recalling" | "speaking" | "listening">("idle");
  const [activeRecall, setActiveRecall] = useState<RecalledRef[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<"en-US" | "vi-VN">("en-US");
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);

  // Paid Expert Unlock 4-Step Checkout Modal & Mobile Info Sheet
  const [showUnlock, setShowUnlock] = useState(false);
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);

  const [visitorName, setVisitorName] = useState("Guest");
  const [visitorRelation, setVisitorRelation] = useState("Visitor");
  const [requestedScope, setRequestedScope] = useState("public");
  const [accessCode, setAccessCode] = useState("");
  const [nameErr, setNameErr] = useState("");
  const [codeErr, setCodeErr] = useState("");
  const [loadErr, setLoadErr] = useState("");

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recogRef = useRef<any>(null);

  const refreshAccess = useCallback(async (agentId: string, sessId = "") => {
    try {
      const r = await api.agentAccess(agentId, sessId);
      setAccess(r.access);
    } catch {}
  }, []);

  useEffect(() => {
    if (!slug) return;
    api
      .publicAgent(slug)
      .then((r) => {
        setAgent(r.agent);
        setIsOwner(r.is_owner);
        setAnchors(r.anchors || []);
        setMood(r.agent.avatar_hue || "calm");
        if (r.is_owner) {
          setVisitorName("Myself");
          setVisitorRelation("Profile Owner");
          setRequestedScope("private");
        } else if (user?.display_name) {
          setVisitorName(user.display_name);
          setVisitorRelation(r.agent.agent_type === "expert" ? "Learner" : "Visitor");
        }
        refreshAccess(r.agent.id);
      })
      .catch((e) => setLoadErr(e.message));
    return () => stopSpeaking();
  }, [slug, user?.id, refreshAccess]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streamText]);

  // Auto-size multiline composer cleanly between 44px and 136px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "44px";
    el.style.height = `${Math.min(136, Math.max(44, el.scrollHeight))}px`;
  }, [input]);

  const startSession = async (openVoiceAfter = false): Promise<Session | null> => {
    if (!agent) return null;
    if (!visitorName.trim()) {
      setNameErr("Please enter your name");
      return null;
    }
    const needsCode =
      !isOwner && (requestedScope === "family" || requestedScope === "friends") && agent.has_access_code;
    if (needsCode && !accessCode.trim()) {
      setCodeErr("Please enter the private access code");
      return null;
    }
    setNameErr("");
    setCodeErr("");
    try {
      const r = await api.createSession(agent.id, {
        visitor_name: visitorName.trim(),
        visitor_relation: visitorRelation.trim() || "Visitor",
        requested_scope: requestedScope,
        access_code: accessCode.trim(),
      });
      setSession(r.session);
      setMessages([]);
      await refreshAccess(agent.id, r.session.id);
      if (openVoiceAfter) {
        setLiveVoiceOpen(true);
      }
      return r.session;
    } catch (ex: any) {
      const msg = ex.message || "Could not start conversation";
      if (msg.toLowerCase().includes("code")) {
        setCodeErr(msg);
      }
      toast.error(msg);
      return null;
    }
  };

  const launchLiveVoice = async () => {
    if (!agent) return;
    if (session) {
      stopSpeaking();
      setSpeakingMsgId(null);
      setLiveVoiceOpen(true);
      return;
    }
    await startSession(true);
  };

  const send = useCallback(
    async (textOverride?: string, opts?: { skipAutoSpeak?: boolean }): Promise<string | null> => {
      const content = (textOverride ?? input).trim();
      if (!content || !session || !agent || streaming) return null;
      setInput("");
      setStreaming(true);
      setStreamText("");
      setCoreState("recalling");
      stopSpeaking();
      setSpeakingMsgId(null);

      const tempUser: ChatMessage = {
        id: Date.now(),
        session_id: session.id,
        role: "user",
        content,
        mood: "calm",
        recalled: [],
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        model_used: "",
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUser]);

      let assembled = "";
      let finalReply: string | null = null;

      await streamChat(session.id, content, {
        onRecall: (refs) => setActiveRecall(refs),
        onMood: (m) => {
          setMood(m);
          setCoreState("speaking");
        },
        onDelta: (delta) => {
          assembled += delta;
          setStreamText(assembled);
        },
        onDone: (payload) => {
          setStreaming(false);
          setStreamText("");
          setCoreState("idle");
          if (payload.message) {
            finalReply = payload.message.content;
            setMessages((prev) => [...prev, payload.message]);
          } else if (assembled) {
            finalReply = assembled;
          }
          refreshAccess(agent.id, session.id);
          if (!opts?.skipAutoSpeak && autoSpeak && payload.message?.content) {
            setCoreState("speaking");
            setSpeakingMsgId(payload.message.id);
            speakText(agent.id, payload.message.content, undefined, () => {
              setCoreState("idle");
              setSpeakingMsgId(null);
            });
          }
        },
        onPaymentRequired: (payload) => {
          setStreaming(false);
          setStreamText("");
          setCoreState("idle");
          setLiveVoiceOpen(false);
          setMessages((prev) => prev.filter((m) => m.id !== tempUser.id));
          setInput(content);
          if (payload.access) setAccess(payload.access);
          setShowUnlock(true);
          toast.info(payload.error || "Unlock full expert access to keep asking questions.");
        },
        onError: (msg) => {
          setStreaming(false);
          setStreamText("");
          setCoreState("idle");
          toast.error(msg);
        },
      });

      return finalReply;
    },
    [agent, autoSpeak, input, refreshAccess, session, streaming, toast]
  );

  const toggleQuickDictation = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      toast.info("Voice input requires Chrome or Edge.");
      return;
    }
    if (listening && recogRef.current) {
      recogRef.current.stop();
      setListening(false);
      setCoreState("idle");
      return;
    }
    const rec = new SR();
    rec.lang = speechLang;
    rec.interimResults = true;
    const baseText = input.trim();
    rec.onstart = () => {
      setListening(true);
      setCoreState("listening");
    };
    rec.onresult = (ev: any) => {
      let spoken = "";
      for (let i = 0; i < ev.results.length; i++) {
        spoken += ev.results[i]?.[0]?.transcript || "";
      }
      const next = [baseText, spoken.trim()].filter(Boolean).join(" ");
      setInput(next);
    };
    rec.onerror = () => {
      setListening(false);
      setCoreState("idle");
    };
    rec.onend = () => {
      setListening(false);
      setCoreState("idle");
    };
    recogRef.current = rec;
    rec.start();
  };

  const toggleSpeakMessage = (m: ChatMessage) => {
    if (!agent) return;
    if (speakingMsgId === m.id) {
      stopSpeaking();
      setSpeakingMsgId(null);
      setCoreState("idle");
      return;
    }
    setCoreState("speaking");
    setSpeakingMsgId(m.id);
    speakText(agent.id, m.content, undefined, () => {
      setCoreState("idle");
      setSpeakingMsgId(null);
    });
  };

  if (loadErr && !agent) {
    return (
      <div className="w-full max-w-xl mx-auto px-4 py-24 text-center">
        <div className="surface-panel rounded-3xl p-8 text-rose-300">{loadErr}</div>
      </div>
    );
  }

  if (!agent) {
    return <div className="py-28 text-center text-slate-400 text-sm">Opening sanctuary...</div>;
  }

  const isExpert = agent.agent_type === "expert";
  const needsCodeNote = !isOwner && agent.has_access_code;
  const scopeOptions = [
    { value: "public", label: isExpert ? "Learner" : "Visitor", description: isExpert ? "Open playbooks & Q&A" : "Public stories & advice" },
    {
      value: "friends",
      label: isExpert ? "Client / Peer" : "Close friend",
      description: `${needsCodeNote ? "Code required · " : ""}${isExpert ? "Unlocks peer notes" : "Unlocks friend memories"}`,
    },
    {
      value: "family",
      label: isExpert ? "Inner Circle" : "Family member",
      description: `${needsCodeNote ? "Code required · " : ""}${isExpert ? "Unlocks inner-circle notes" : "Unlocks family stories"}`,
    },
    ...(isOwner ? [{ value: "private", label: "Myself (Owner)", description: "Full archive access" }] : []),
  ];

  const feeBps = access?.platform_fee_bps ?? agent.platform_fee_bps ?? health?.default_platform_fee_bps ?? 2000;
  const platformPct = Math.round(feeBps / 100);
  const creatorPct = 100 - platformPct;
  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant")?.content || "";

  return (
    <div className="relative min-h-[calc(100dvh-3.5rem)] lg:min-h-[calc(100dvh-4.25rem)] overflow-hidden">
      <div className="absolute inset-0 z-0 pointer-events-none select-none">
        <img src="/art/sanctuary-chamber.jpg" alt="" className="w-full h-full object-cover opacity-35 mix-blend-lighten" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#03060F]/78 via-[#03060F]/65 to-[#03060F]/95" />
      </div>

      <div className="relative z-10 w-full max-w-7xl mx-auto px-0 sm:px-6 py-0 lg:py-6 flex flex-col lg:grid lg:grid-cols-12 lg:gap-6">
        {/* Desktop Left Presence Column */}
        <aside className="hidden lg:block lg:col-span-4 space-y-4">
          <div className="surface-elevated rounded-[30px] p-6 flex flex-col items-center text-center">
            <div className="w-full flex items-center justify-between text-xs text-slate-400 mb-1">
              <span className="inline-flex items-center gap-2 text-sky-300 font-medium">
                <LiveWaveform
                  active={coreState === "speaking" || coreState === "recalling" || coreState === "listening"}
                  color={coreState === "recalling" ? "bg-amber-400" : "bg-sky-400"}
                />
                {coreState === "recalling"
                  ? isExpert
                    ? "Recalling notes..."
                    : "Remembering..."
                  : coreState === "speaking"
                  ? "Speaking"
                  : coreState === "listening"
                  ? "Listening"
                  : "Present"}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-[11px] text-amber-200">
                <MoodAuraIcon mood={mood} className="w-3 h-3" />
                {MOOD_LABELS[mood] || "Calm"}
              </span>
            </div>

            <NeuralCore mood={mood} hue={agent.avatar_hue} state={coreState} size={232} />

            <h1 className="font-display text-2xl font-bold text-white tracking-tight mt-1">{agent.full_name}</h1>
            {isExpert && agent.domain && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[11px] text-sky-200">
                <DomainExpertEmblem className="w-3.5 h-3.5" /> {agent.domain}
              </div>
            )}
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed max-w-xs">{agent.tagline}</p>

            {/* Primary Live Voice & Controls */}
            <div className="w-full mt-5 space-y-2.5">
              <button
                type="button"
                onClick={launchLiveVoice}
                className="w-full h-10 rounded-full btn-luminous text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <LiveVoiceCallIcon className="w-4 h-4" />
                <span>Start Live Voice Call</span>
              </button>

              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) {
                      stopSpeaking();
                      setSpeakingMsgId(null);
                      setCoreState("idle");
                    }
                    setAutoSpeak(!autoSpeak);
                  }}
                  className={`h-9 flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-full text-xs font-medium border transition whitespace-nowrap ${
                    autoSpeak
                      ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
                      : "bg-white/[0.04] border-white/[0.1] text-slate-300 hover:bg-white/[0.08]"
                  }`}
                >
                  {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  {autoSpeak ? "Auto-Read On" : "Auto-Read Off"}
                </button>

                {isOwner && (
                  <Link
                    to={`/studio/${agent.id}`}
                    className="h-9 flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-full text-xs font-medium bg-white/[0.04] border border-white/[0.1] text-sky-300 hover:border-sky-400/40 transition whitespace-nowrap"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Edit Studio
                  </Link>
                )}
              </div>
            </div>

            {/* Paid Expert Access Banner */}
            {agent.is_paid && access && (
              <div className="mt-4 w-full rounded-2xl bg-[#040712]/80 border border-white/[0.08] p-3.5 text-left space-y-2">
                {access.has_access ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-300 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {access.is_owner
                        ? "Owner full access"
                        : access.pass
                        ? `Pass active until ${new Date(access.pass.expires_at).toLocaleDateString()}`
                        : "Full Q&A unlocked"}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-amber-200 font-medium inline-flex items-center gap-1.5">
                        <RevenueSplitIcon className="w-3.5 h-3.5" /> Paid Expert Q&amp;A
                      </span>
                      <span className="text-slate-400 text-[11px]">
                        {access.preview_remaining > 0 ? `${access.preview_remaining} free left` : "Preview ended"}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {agent.price_susd_base > 0 && `${formatBaseUnits(agent.price_susd_base)} SUSD`}
                      {agent.price_susd_base > 0 && agent.price_ckb_shannons > 0 && " or "}
                      {agent.price_ckb_shannons > 0 && `${formatBaseUnits(agent.price_ckb_shannons)} CKB`}
                      {` · ${agent.access_duration_days}d · ${creatorPct}% to expert`}
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowUnlock(true)}
                      className="w-full h-9 rounded-xl btn-gold text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <RevenueSplitIcon className="w-3.5 h-3.5" /> Unlock Full Q&amp;A
                    </button>
                  </>
                )}
              </div>
            )}

            {anchors.length > 0 && (
              <div className="mt-4 w-full px-3 py-2 rounded-2xl bg-emerald-500/[0.08] border border-emerald-400/25 text-xs text-emerald-200 flex items-center justify-center gap-2">
                <SoulAnchorIcon className="w-4 h-4" />
                <span>Originality sealed on CKB</span>
              </div>
            )}
          </div>

          {/* Live Surfacing Memories / Field Notes */}
          <div className="surface-panel rounded-[26px] p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 text-amber-300 font-medium">
                <SynapseMemoryIcon className="w-4 h-4" />
                {isExpert ? "Field notes surfacing" : "Memories surfacing"}
              </span>
              {activeRecall.length > 0 && (
                <span className="text-slate-400 text-[11px]">{activeRecall.length} matched</span>
              )}
            </div>

            {activeRecall.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                {isExpert
                  ? "Relevant case studies and playbooks will appear here as you ask questions."
                  : "As you talk, relevant stories from this archive will gently surface here."}
              </p>
            ) : (
              <div className="space-y-2">
                {activeRecall.map((r) => (
                  <div
                    key={r.memory_id}
                    className="p-3 rounded-2xl bg-[#040712]/85 border border-amber-400/20 text-xs animate-fade-up space-y-1.5"
                  >
                    <div className="font-medium text-slate-100 leading-snug">{r.title}</div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {CATEGORY_LABELS[r.category] || "Archive"}
                        {r.timeframe && ` · ${r.timeframe}`}
                      </span>
                      <span className="font-mono text-sky-300/80">{Math.round(Math.min(1, r.score) * 100)}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Conversation Panel (Full-bleed 100dvh native Messenger layout on mobile) */}
        <section className="lg:col-span-8 surface-elevated rounded-none sm:rounded-[30px] border-x-0 sm:border-x border-t-0 sm:border-t flex flex-col overflow-hidden h-[calc(100dvh-3.5rem)] lg:h-[calc(100dvh-7.5rem)]">
          {/* Mobile Compact Agent Presence Header */}
          <div className="lg:hidden px-3.5 py-2.5 border-b border-white/[0.08] bg-[#040814]/85 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileInfoOpen(true)}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <div className="shrink-0">
                <NeuralCore mood={mood} hue={agent.avatar_hue} state={coreState} size={40} />
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-white truncate leading-tight">
                  {agent.full_name}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-sky-300 mt-0.5">
                  <LiveWaveform
                    active={coreState === "speaking" || coreState === "recalling" || coreState === "listening"}
                    color={coreState === "recalling" ? "bg-amber-400" : "bg-sky-400"}
                  />
                  <span className="truncate">
                    {coreState === "recalling"
                      ? isExpert
                        ? "Recalling..."
                        : "Remembering..."
                      : coreState === "speaking"
                      ? "Speaking"
                      : coreState === "listening"
                      ? "Listening"
                      : MOOD_LABELS[mood] || "Present"}
                  </span>
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {agent.is_paid && !isOwner && !access?.has_access && (
                <button
                  type="button"
                  onClick={() => setShowUnlock(true)}
                  className="h-9 px-2.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <RevenueSplitIcon className="w-3.5 h-3.5" /> Unlock
                </button>
              )}
              <button
                type="button"
                onClick={launchLiveVoice}
                className="h-9 w-9 inline-flex items-center justify-center rounded-full btn-luminous text-white"
                aria-label="Start Live Voice Call"
                title="Start Live Voice Call"
              >
                <LiveVoiceCallIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMobileInfoOpen(true)}
                className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] border border-white/[0.1] text-slate-300"
                aria-label="Agent info and recalled memories"
                title="Agent details"
              >
                <Info className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!session ? (
            <div className="flex-1 overflow-y-auto flex items-center justify-center p-4 sm:p-10">
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  startSession(false);
                }}
                className="w-full max-w-md space-y-3.5 sm:space-y-5 animate-fade-up"
              >
                <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-400/25 text-sky-200 text-xs font-medium">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Before we begin</span>
                </div>
                <div>
                  <h2 className="font-display text-xl sm:text-3xl font-bold text-white leading-tight">
                    {isExpert ? `Introduce yourself` : `Who are you in ${agent.full_name.split("—")[0].trim()}'s life?`}
                  </h2>
                  <p className="hidden sm:block text-xs text-slate-400 mt-1.5 leading-relaxed">
                    {isExpert
                      ? `Share your name so answers fit your context.${agent.is_paid && agent.free_preview_messages > 0 ? ` Includes ${agent.free_preview_messages} free preview questions.` : ""}`
                      : "Sharing your relationship keeps the tone familiar and unlocks stories meant for you."}
                  </p>
                </div>

                <div className="space-y-3.5">
                  <TextInput
                    label="Your name"
                    value={visitorName}
                    onChange={(e) => {
                      setVisitorName(e.target.value);
                      setNameErr("");
                    }}
                    error={nameErr}
                    placeholder="e.g. Maya"
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <TextInput
                      label={isExpert ? "Your role" : "Your relationship"}
                      value={visitorRelation}
                      onChange={(e) => setVisitorRelation(e.target.value)}
                      placeholder={isExpert ? "Founder / Engineer..." : "Granddaughter / Friend..."}
                    />
                    <CustomSelect
                      label="Access level"
                      value={requestedScope}
                      options={scopeOptions}
                      onChange={(v) => {
                        setRequestedScope(v);
                        setCodeErr("");
                      }}
                    />
                  </div>

                  {!isOwner && (requestedScope === "family" || requestedScope === "friends") && agent.has_access_code && (
                    <TextInput
                      label={isExpert ? "Inner-circle access code" : "Family / Private access code"}
                      icon={<Lock className="w-4 h-4 text-amber-300" />}
                      mono
                      value={accessCode}
                      onChange={(e) => {
                        setAccessCode(e.target.value);
                        setCodeErr("");
                      }}
                      error={codeErr}
                      hint={
                        isExpert
                          ? "Ask the expert owner for the access code to unlock private notes."
                          : "Ask the profile owner for the private code to unlock family & close friend stories."
                      }
                      placeholder="Enter access code..."
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="submit"
                    className="h-11 rounded-2xl font-semibold text-xs sm:text-sm text-white btn-luminous inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap"
                  >
                    <span>Start Chat</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startSession(true)}
                    className="h-11 rounded-2xl font-semibold text-xs sm:text-sm bg-white/[0.06] hover:bg-white/[0.12] border border-sky-400/30 text-sky-100 inline-flex items-center justify-center gap-1.5 sm:gap-2 transition whitespace-nowrap"
                  >
                    <LiveVoiceCallIcon className="w-4 h-4 text-sky-300" />
                    <span>Live Voice</span>
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <>
              {/* Conversation Header (hidden on < sm because mobile has compact Presence Header above) */}
              <div className="hidden sm:flex px-5 py-3.5 border-b border-white/[0.08] flex-wrap items-center justify-between gap-2 text-xs bg-white/[0.02]">
                <div className="flex items-center gap-2.5">
                  <LivingMemoryEmblem className="w-4 h-4 shrink-0" />
                  <span className="text-slate-300">
                    Talking as <strong className="text-white">{session.visitor_name}</strong>{" "}
                    <span className="text-slate-400">({session.visitor_relation})</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-400/25 text-[11px] text-sky-200">
                    {SCOPE_LABELS[session.allowed_scope] || session.allowed_scope}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {/* Voice Language Switcher */}
                  <div className="inline-flex p-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px]">
                    {(
                      [
                        { code: "en-US", label: "EN" },
                        { code: "vi-VN", label: "VI" },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setSpeechLang(l.code)}
                        className={`h-7 px-2.5 rounded-full font-semibold transition ${
                          speechLang === l.code ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setLiveVoiceOpen(true)}
                    className="h-8 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 font-medium transition whitespace-nowrap"
                  >
                    <LiveVoiceCallIcon className="w-3.5 h-3.5" />
                    <span>Live Voice</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      stopSpeaking();
                      setSession(null);
                    }}
                    className="h-8 px-3 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-300 hover:text-white transition whitespace-nowrap"
                  >
                    Switch role
                  </button>
                </div>
              </div>

              {/* Message Feed */}
              <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
                {messages.length === 0 && !streaming && (
                  <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-5">
                    <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-400/25 flex items-center justify-center">
                      <LiveVoiceCallIcon className="w-6 h-6 text-sky-300" />
                    </div>
                    <p className="text-slate-300 text-sm leading-relaxed">
                      {isExpert ? (
                        <>
                          Ask <strong className="text-white">{agent.full_name}</strong> a practical question about{" "}
                          <span className="text-sky-300">{agent.domain || "their craft"}</span> — by text or Live Voice.
                        </>
                      ) : (
                        <>
                          Say hello to <strong className="text-white">{agent.full_name}</strong> over text or launch a
                          natural Live Voice call.
                        </>
                      )}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {(agent.slug === "albert-einstein"
                        ? [
                            "Tell me about the pocket compass that sparked your wonder at age five.",
                            "What happened during your miraculous year in 1905 at the Bern Patent Office?",
                            "Why did you disagree with Niels Bohr about quantum mechanics?",
                          ]
                        : agent.slug === "leonardo-da-vinci"
                        ? [
                            "How did you paint the Mona Lisa's smile with sfumato?",
                            "Tell me about your midnight anatomical dissections and the heart's vortices.",
                            "Why do you write backwards in mirror script across your notebooks?",
                          ]
                        : agent.slug === "customs-trade-veteran"
                        ? [
                            "How do I classify a multi-function product cleanly under GRI 1–6 HS rules?",
                            "What Certificate of Origin (EVFTA/CPTPP) mistakes trigger tariff penalties?",
                            "How should an export factory prepare for a Post-Clearance Audit (PCA)?",
                          ]
                        : agent.slug === "education-learning-architect"
                        ? [
                            "Why does re-reading highlighted notes fail, and how do I use Active Recall?",
                            "How can teachers design AI-resilient assessments that build real critical thinking?",
                            "What practical classroom strategies help students with ADHD or math anxiety thrive?",
                          ]
                        : agent.slug === "astronaut-orbital-commander"
                        ? [
                            "What does a 6-hour spacewalk (EVA) physically feel like outside the airlock?",
                            "Why does slowing down in orbit actually help you catch up to the space station?",
                            "How do astronauts stay calm when a fire or ammonia alarm rings 400 km above Earth?",
                          ]
                        : agent.slug === "marcus-vance-go"
                        ? [
                            "What's your go-to rule for avoiding costly production mistakes?",
                            "Walk me through one real architecture trade-off you led.",
                            "How do you design reliable payment or ledger flows?",
                          ]
                        : agent.slug === "arthur-lin"
                        ? [
                            "Tell me about your favorite memory?",
                            "What advice do you always come back to?",
                            "Tell me about the day you met Clara.",
                          ]
                        : isExpert
                        ? [
                            "What is the first principle you rely on most in your field?",
                            "Tell me about a hard lesson or trade-off from your real experience.",
                            "What advice would you give someone starting out today?",
                          ]
                        : [
                            "Tell me about a memory you hold closest to your heart.",
                            "What life lesson do you always come back to?",
                            "Who shaped your life the most?",
                          ]
                      ).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => send(s)}
                          className="px-4 py-2 rounded-full text-xs bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.1] text-slate-200 transition text-left"
                        >
                          “{s}”
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m) => {
                  const isUser = m.role === "user";
                  const isSpeakingThis = speakingMsgId === m.id;
                  return (
                    <div key={m.id} className={`flex ${isUser ? "justify-end" : "justify-start"} animate-fade-up`}>
                      <div className={`max-w-[84%] space-y-1.5 ${isUser ? "items-end" : "items-start"} flex flex-col`}>
                        <div className="flex items-center gap-2 px-1 text-[11px] text-slate-400">
                          <span className="font-medium text-slate-300">
                            {isUser ? session.visitor_name : agent.full_name}
                          </span>
                          {m.created_at && <span className="text-slate-500">{formatClock(m.created_at)}</span>}
                        </div>

                        <div
                          className={`rounded-[22px] px-5 py-3.5 text-[14px] leading-[1.7] whitespace-pre-wrap ${
                            isUser
                              ? "bg-gradient-to-br from-sky-500/25 via-indigo-500/25 to-violet-500/20 border border-sky-400/30 text-white shadow-lg shadow-sky-950/40"
                              : "bg-[#060B18]/92 border border-white/[0.09] text-slate-100 shadow-xl"
                          }`}
                        >
                          <div>{m.content}</div>

                          {!isUser && (
                            <div className="mt-3 pt-2.5 border-t border-white/[0.07] space-y-2">
                              {m.recalled && m.recalled.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {m.recalled.slice(0, 3).map((ref) => (
                                    <span
                                      key={ref.memory_id}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/[0.08] border border-amber-400/20 text-[10px] text-amber-200/90"
                                    >
                                      <SynapseMemoryIcon className="w-2.5 h-2.5" />
                                      {ref.title}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-4 text-xs text-slate-400">
                                <span className="inline-flex items-center gap-1.5 text-amber-300/90">
                                  <MoodAuraIcon mood={m.mood} className="w-3.5 h-3.5" />
                                  {MOOD_LABELS[m.mood] || "Calm"}
                                </span>
                                <div className="flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(m.content);
                                      toast.success("Copied reply!");
                                    }}
                                    className="inline-flex items-center gap-1 text-slate-400 hover:text-white transition"
                                    title="Copy message"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => toggleSpeakMessage(m)}
                                    className={`inline-flex items-center gap-1.5 transition ${
                                      isSpeakingThis ? "text-amber-300 font-medium" : "text-sky-300 hover:text-sky-200"
                                    }`}
                                  >
                                    {isSpeakingThis ? (
                                      <>
                                        <Square className="w-3 h-3 fill-current" /> Stop
                                      </>
                                    ) : (
                                      <>
                                        <Volume2 className="w-3.5 h-3.5" /> Listen
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {streaming && (
                  <div className="flex justify-start animate-fade-up">
                    <div className="max-w-[84%] rounded-[22px] px-5 py-3.5 text-[14px] leading-[1.7] bg-[#060B18]/92 border border-sky-400/35 text-slate-100 whitespace-pre-wrap">
                      {streamText ? (
                        <>
                          {streamText}
                          <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-sky-300 rounded-sm animate-pulse" />
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-sky-300 text-xs">
                          <LiveWaveform active color="bg-amber-400" />
                          {isExpert ? "Reviewing field notes..." : "Remembering..."}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Composer Bar */}
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
                className="p-2.5 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-white/[0.08] flex items-end gap-2 bg-[#040711]/95 shrink-0"
              >
                <button
                  type="button"
                  onClick={toggleQuickDictation}
                  className={`h-11 w-11 inline-flex items-center justify-center rounded-2xl border transition shrink-0 ${
                    listening
                      ? "bg-rose-500/20 border-rose-400 text-rose-200 animate-pulse"
                      : "bg-white/[0.04] border-white/[0.1] text-slate-300 hover:text-white hover:bg-white/[0.09]"
                  }`}
                  title={`Dictate voice (${speechLang})`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <VoiceMicOrbIcon className="w-5 h-5" />}
                </button>

                <button
                  type="button"
                  onClick={() => setLiveVoiceOpen(true)}
                  className="h-11 w-11 sm:w-auto sm:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-2xl border border-sky-400/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-xs font-semibold transition shrink-0 whitespace-nowrap"
                  title="Open hands-free Live Voice conversation"
                >
                  <LiveVoiceCallIcon className="w-4 h-4" />
                  <span className="hidden sm:inline">Live</span>
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder={
                    listening
                      ? "Listening... speak naturally"
                      : `Message ${agent.full_name.split("—")[0].trim()}...`
                  }
                  className="flex-1 min-w-0 min-h-[44px] max-h-[136px] py-2.5 px-3.5 sm:px-4 rounded-2xl surface-input text-base sm:text-sm text-white placeholder:text-slate-500 resize-none leading-relaxed"
                />

                <button
                  type="submit"
                  disabled={streaming || !input.trim()}
                  className="h-11 w-11 inline-flex items-center justify-center rounded-2xl btn-luminous text-white disabled:opacity-40 shrink-0"
                  aria-label="Send message"
                >
                  <ChatSendSparkIcon className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Full-Screen Hands-Free Live Voice Conversation Mode */}
      {session && (
        <LiveVoiceOverlay
          open={liveVoiceOpen}
          onClose={() => setLiveVoiceOpen(false)}
          agent={agent}
          mood={mood}
          speechLang={speechLang}
          onChangeSpeechLang={setSpeechLang}
          activeRecall={activeRecall}
          streamText={streamText}
          streaming={streaming}
          lastAssistantReply={lastAssistantMsg}
          onSendSpokenTurn={(spokenText) => send(spokenText, { skipAutoSpeak: true })}
        />
      )}

      {/* Mobile Agent Presence & Recalled Memories Bottom Sheet */}
      {mobileInfoOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] lg:hidden flex items-end justify-center bg-black/75 backdrop-blur-md animate-fade-up"
            onClick={() => setMobileInfoOpen(false)}
          >
            <div
              className="w-full max-h-[86dvh] overflow-y-auto surface-elevated rounded-t-[28px] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] border-t border-white/[0.15] space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 rounded-full bg-white/20 mx-auto -mt-1" />
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <NeuralCore mood={mood} hue={agent.avatar_hue} state={coreState} size={64} />
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-bold text-white truncate">{agent.full_name}</h3>
                    {isExpert && agent.domain && (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] text-sky-200">
                        <DomainExpertEmblem className="w-3.5 h-3.5" /> {agent.domain}
                      </div>
                    )}
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{agent.tagline}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileInfoOpen(false)}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.06] text-slate-300 shrink-0"
                  aria-label="Close agent details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMobileInfoOpen(false);
                    launchLiveVoice();
                  }}
                  className="col-span-2 h-11 rounded-full btn-luminous text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <LiveVoiceCallIcon className="w-4 h-4" /> Start Live Voice Call
                </button>
                <div className="col-span-2 flex items-center justify-between px-3.5 py-2 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-xs">
                  <span className="text-slate-400">Voice language</span>
                  <div className="inline-flex p-0.5 rounded-full bg-black/40 border border-white/[0.08] text-[11px]">
                    {(
                      [
                        { code: "en-US", label: "EN" },
                        { code: "vi-VN", label: "VI" },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setSpeechLang(l.code)}
                        className={`h-7 px-3 rounded-full font-semibold transition ${
                          speechLang === l.code ? "bg-sky-500/25 text-white" : "text-slate-400"
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) {
                      stopSpeaking();
                      setSpeakingMsgId(null);
                      setCoreState("idle");
                    }
                    setAutoSpeak(!autoSpeak);
                  }}
                  className={`h-10 rounded-full text-xs font-medium border inline-flex items-center justify-center gap-1.5 ${
                    autoSpeak
                      ? "bg-amber-500/15 border-amber-400/40 text-amber-200"
                      : "bg-white/[0.04] border-white/[0.1] text-slate-300"
                  }`}
                >
                  {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  {autoSpeak ? "Auto-Read On" : "Auto-Read Off"}
                </button>
                {isOwner ? (
                  <Link
                    to={`/studio/${agent.id}`}
                    onClick={() => setMobileInfoOpen(false)}
                    className="h-10 rounded-full text-xs font-medium bg-white/[0.04] border border-white/[0.1] text-sky-300 inline-flex items-center justify-center gap-1.5"
                  >
                    <Settings2 className="w-3.5 h-3.5" /> Edit Studio
                  </Link>
                ) : (
                  <div className="h-10 rounded-full bg-white/[0.04] border border-white/[0.08] text-xs text-amber-200 inline-flex items-center justify-center gap-1.5">
                    <MoodAuraIcon mood={mood} className="w-3.5 h-3.5" />
                    {MOOD_LABELS[mood] || "Calm"}
                  </div>
                )}
              </div>

              {agent.is_paid && (
                <div className="p-4 rounded-2xl bg-[#040712]/80 border border-amber-400/25 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-200">Paid Expert Q&amp;A</span>
                    <span className="text-[11px] font-mono text-emerald-300">{creatorPct}% Creator Split</span>
                  </div>
                  {access?.has_access ? (
                    <div className="flex items-center gap-1.5 text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{isOwner ? "Creator access active" : "Unlimited Q&A Pass active"}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileInfoOpen(false);
                        setShowUnlock(true);
                      }}
                      className="w-full h-10 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-100 font-semibold"
                    >
                      Unlock Pass · {formatBaseUnits(agent.price_susd_base)} SUSD / {formatBaseUnits(agent.price_ckb_shannons)} CKB
                    </button>
                  )}
                </div>
              )}

              {anchors.length > 0 && (
                <div className="p-3 rounded-2xl bg-sky-500/[0.07] border border-sky-400/20 flex items-center gap-2 text-xs text-sky-200">
                  <SoulAnchorIcon className="w-4 h-4 shrink-0" />
                  <span>Originality sealed on CKB ({anchors.length}x)</span>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <SynapseMemoryIcon className="w-4 h-4" />
                  <span>{isExpert ? "Recalled Field Notes" : "Memories Recalled"}</span>
                </div>
                {activeRecall.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Relevant notes and memories will surface here as you talk.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeRecall.map((r) => (
                      <div key={r.memory_id} className="p-3 rounded-2xl bg-[#040712]/80 border border-amber-400/20 text-xs">
                        <div className="font-medium text-white">{r.title}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {CATEGORY_LABELS[r.category] || "Archive"}
                          {r.timeframe && ` · ${r.timeframe}`}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Sign-in Prompt for Guests Trying to Unlock Paid Expert */}
      {showUnlock && agent.is_paid && !user && (
        <div
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-up"
          onClick={() => setShowUnlock(false)}
        >
          <div
            className="w-full sm:max-w-md surface-elevated rounded-t-[28px] sm:rounded-[30px] p-6 sm:p-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-7 space-y-5 border border-white/[0.14] text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end -mt-2 -mr-2">
              <button
                type="button"
                onClick={() => setShowUnlock(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center mx-auto">
              <RevenueSplitIcon className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-xl font-bold text-white">Sign in to unlock {agent.full_name}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Your {agent.access_duration_days}-day Expert Pass stays linked to your account across devices.
              </p>
            </div>
            <Link
              to="/auth"
              className="w-full h-11 rounded-2xl btn-luminous text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <span>Sign in &amp; Continue</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      )}

      {/* Production 4-Step Paid Expert Unlock Modal */}
      {agent.is_paid && user && (
        <PaymentStepperModal
          open={showUnlock}
          onClose={() => setShowUnlock(false)}
          badgeText="Expert Q&A Pass · Revenue Split"
          title={agent.full_name}
          subtitle={agent.domain ? `${agent.domain} · Unlimited Q&A` : "Unlimited expert Q&A access"}
          durationLabel={`${agent.access_duration_days} days`}
          priceSUSD={agent.price_susd_base}
          priceCKB={agent.price_ckb_shannons}
          previewSplit={{
            creatorPct,
            platformPct,
            supportsAtomicSUSD: Boolean(access?.supports_onchain_split_susd),
            supportsAtomicCKB: Boolean(access?.supports_onchain_split_ckb),
          }}
          explorerTxPrefix={health?.ckb_explorer_tx}
          ckbFaucetUrl={health?.ckb_faucet}
          susdFaucetUrl={health?.susd_faucet}
          successCtaLabel="Continue Chatting Now"
          onSuccessCta={() => refreshAccess(agent.id, session?.id || "")}
          onCreateOrder={async (chosenAsset, senderAddr) => {
            const r = await api.createAgentAccessOrder(agent.id, {
              asset: chosenAsset,
              sender_address: senderAddr,
            });
            const o = r.order;
            const fPct = Math.round(o.fee_bps / 100);
            return {
              id: o.id,
              asset: o.asset,
              amountBase: o.total_amount_base,
              treasuryAddress: o.treasury_address,
              status: o.status,
              txHash: o.tx_hash || undefined,
              txStatus: o.tx_status || undefined,
              errorMessage: o.error_message || undefined,
              expiresAt: o.expires_at,
              confirmedAt: o.confirmed_at,
              split: {
                creatorPct: 100 - fPct,
                platformPct: fPct,
                creatorShareBase: o.creator_share_base,
                platformFeeBase: o.platform_fee_base,
                splitMode: o.split_mode,
                creatorWallet: o.creator_wallet || undefined,
              },
            };
          }}
          onVerifyOrder={async (orderId, txHash, senderAddr) => {
            const vr = await api.verifyAgentAccessOrder(orderId, {
              tx_hash: txHash,
              sender_address: senderAddr,
            });
            const o = vr.order;
            const fPct = Math.round(o.fee_bps / 100);
            if (vr.verified) {
              await refreshAccess(agent.id, session?.id || "");
            }
            return {
              verified: vr.verified,
              message: vr.message,
              order: {
                id: o.id,
                asset: o.asset,
                amountBase: o.total_amount_base,
                treasuryAddress: o.treasury_address,
                status: o.status,
                txHash: o.tx_hash || undefined,
                txStatus: o.tx_status || undefined,
                errorMessage: o.error_message || undefined,
                expiresAt: o.expires_at,
                confirmedAt: o.confirmed_at,
                split: {
                  creatorPct: 100 - fPct,
                  platformPct: fPct,
                  creatorShareBase: o.creator_share_base,
                  platformFeeBase: o.platform_fee_base,
                  splitMode: o.split_mode,
                  creatorWallet: o.creator_wallet || undefined,
                },
              },
            };
          }}
        />
      )}
    </div>
  );
}
