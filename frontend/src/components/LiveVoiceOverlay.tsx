import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MicOff, PhoneOff, Radio, RotateCcw, Sparkles, Volume2, X } from "lucide-react";
import type { Agent, RecalledRef } from "../lib/types";
import { MOOD_LABELS } from "../lib/labels";
import { speakText, stopSpeaking } from "../lib/api";
import { NeuralCore } from "./NeuralCore";
import { LiveEqualizer, MoodAuraIcon, SynapseMemoryIcon, VoiceMicOrbIcon } from "./BrandIcons";
import { useToast } from "./ui/Toast";

export interface LiveVoiceOverlayProps {
  open: boolean;
  onClose: () => void;
  agent: Agent;
  mood: string;
  speechLang: "en-US" | "vi-VN";
  onChangeSpeechLang: (lang: "en-US" | "vi-VN") => void;
  activeRecall: RecalledRef[];
  streamText: string;
  streaming: boolean;
  lastAssistantReply: string;
  /** Sends a spoken user turn through the real SSE chat pipeline and resolves with the final assistant reply text (or null if blocked/errored). */
  onSendSpokenTurn: (text: string) => Promise<string | null>;
}

type VoicePhase = "idle" | "listening" | "recalling" | "speaking";

export function LiveVoiceOverlay({
  open,
  onClose,
  agent,
  mood,
  speechLang,
  onChangeSpeechLang,
  activeRecall,
  streamText,
  streaming,
  lastAssistantReply,
  onSendSpokenTurn,
}: LiveVoiceOverlayProps) {
  const toast = useToast();
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [muted, setMuted] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [lastUserSpoken, setLastUserSpoken] = useState("");
  const [voiceEngine, setVoiceEngine] = useState<"elevenlabs" | "web_speech" | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [srSupported, setSrSupported] = useState(true);
  const [compactScreen, setCompactScreen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    const onResize = () => setCompactScreen(window.innerWidth < 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const openRef = useRef(open);
  openRef.current = open;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const langRef = useRef(speechLang);
  langRef.current = speechLang;

  const recogRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number>(0);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopMicMeter = useCallback(() => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = 0;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recogRef.current) {
      try {
        recogRef.current.onend = null;
        recogRef.current.onerror = null;
        recogRef.current.onresult = null;
        recogRef.current.stop();
      } catch {}
      recogRef.current = null;
    }
  }, []);

  const startMicMeter = useCallback(async () => {
    if (streamRef.current || mutedRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!openRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      const ctx: AudioContext = new AC();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!openRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 255;
        setAudioLevel(mutedRef.current ? 0 : Math.min(1, avg * 2.6));
        meterRafRef.current = requestAnimationFrame(tick);
      };
      meterRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Mic meter optional — SpeechRecognition may still prompt or show permission status
    }
  }, []);

  const startListening = useCallback(() => {
    if (!openRef.current || mutedRef.current) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setSrSupported(false);
      setPhase("idle");
      return;
    }
    setSrSupported(true);
    stopRecognition();
    stopSpeaking();

    const rec = new SR();
    rec.lang = langRef.current;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let finalCaptured = "";

    rec.onstart = () => {
      if (!openRef.current) return;
      setPhase("listening");
      setLiveTranscript("");
      startMicMeter();
    };

    rec.onresult = (ev: any) => {
      let interim = "";
      let fin = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const chunk = ev.results[i]?.[0]?.transcript || "";
        if (ev.results[i].isFinal) fin += chunk;
        else interim += chunk;
      }
      if (fin) finalCaptured = (finalCaptured + " " + fin).trim();
      setLiveTranscript((finalCaptured + " " + interim).trim());
    };

    rec.onerror = (ev: any) => {
      const code = ev?.error;
      if (code === "not-allowed" || code === "service-not-allowed") {
        toast.error("Microphone permission denied. Allow mic access in your browser to use Live Voice.");
        setMuted(true);
        setPhase("idle");
        stopMicMeter();
        return;
      }
      if (code === "no-speech" && openRef.current && handsFreeRef.current && !mutedRef.current && phaseRef.current === "listening") {
        // Quiet pause — gently keep listening
        restartTimerRef.current = setTimeout(() => {
          if (openRef.current && handsFreeRef.current && !mutedRef.current && phaseRef.current === "listening") {
            startListening();
          }
        }, 300);
      }
    };

    rec.onend = async () => {
      recogRef.current = null;
      if (!openRef.current) return;

      const spoken = finalCaptured.trim();
      if (spoken) {
        setLastUserSpoken(spoken);
        setLiveTranscript("");
        setPhase("recalling");
        const reply = await onSendSpokenTurn(spoken);
        if (!openRef.current) return;
        if (reply && reply.trim()) {
          setPhase("speaking");
          await speakText(
            agent.id,
            reply,
            (eng) => setVoiceEngine(eng),
            () => {
              if (!openRef.current) return;
              if (handsFreeRef.current && !mutedRef.current) {
                setPhase("idle");
                restartTimerRef.current = setTimeout(() => {
                  if (openRef.current && handsFreeRef.current && !mutedRef.current) {
                    startListening();
                  }
                }, 380);
              } else {
                setPhase("idle");
              }
            }
          );
        } else {
          setPhase("idle");
        }
      } else if (handsFreeRef.current && !mutedRef.current && phaseRef.current === "listening") {
        restartTimerRef.current = setTimeout(() => {
          if (openRef.current && handsFreeRef.current && !mutedRef.current && phaseRef.current === "listening") {
            startListening();
          }
        }, 350);
      } else if (phaseRef.current === "listening") {
        setPhase("idle");
      }
    };

    recogRef.current = rec;
    try {
      rec.start();
    } catch {
      setPhase("idle");
    }
  }, [agent.id, onSendSpokenTurn, startMicMeter, stopMicMeter, stopRecognition, toast]);

  // Lifecycle when overlay opens/closes
  useEffect(() => {
    if (!open) {
      stopRecognition();
      stopMicMeter();
      stopSpeaking();
      setPhase("idle");
      setLiveTranscript("");
      setElapsedSec(0);
      return;
    }

    setMuted(false);
    setElapsedSec(0);
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    const boot = setTimeout(() => {
      if (openRef.current) startListening();
    }, 260);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      clearInterval(timer);
      clearTimeout(boot);
      window.removeEventListener("keydown", onKey);
      stopRecognition();
      stopMicMeter();
      stopSpeaking();
    };
  }, [open]);

  // Restart recognition smoothly when user flips speech language while listening
  useEffect(() => {
    if (open && phase === "listening" && !muted) {
      startListening();
    }
  }, [speechLang]);

  if (!open) return null;

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const ss = String(elapsedSec % 60).padStart(2, "0");
  const effectivePhase: VoicePhase = streaming ? "recalling" : phase;

  const statusText =
    effectivePhase === "listening"
      ? "Listening to your voice..."
      : effectivePhase === "recalling"
      ? agent.agent_type === "expert"
        ? "Recalling field notes..."
        : "Remembering..."
      : effectivePhase === "speaking"
      ? `${agent.full_name} is speaking`
      : muted
      ? "Microphone muted"
      : "Tap the orb to speak";

  const handleCentralAction = () => {
    if (effectivePhase === "recalling") return;
    if (effectivePhase === "speaking") {
      // Natural human barge-in: interrupt agent speech & immediately listen
      stopSpeaking();
      setMuted(false);
      startListening();
      return;
    }
    if (effectivePhase === "listening") {
      // Finish sentence right now
      try {
        recogRef.current?.stop();
      } catch {}
      return;
    }
    setMuted(false);
    startListening();
  };

  const toggleMute = () => {
    if (!muted) {
      setMuted(true);
      stopRecognition();
      if (phase === "listening") setPhase("idle");
    } else {
      setMuted(false);
      if (phase === "idle") startListening();
    }
  };

  const replayLast = () => {
    if (!lastAssistantReply) return;
    stopRecognition();
    setPhase("speaking");
    speakText(agent.id, lastAssistantReply, (eng) => setVoiceEngine(eng), () => {
      if (openRef.current) setPhase("idle");
    });
  };

  return createPortal(
    <div className="fixed inset-0 h-[100dvh] z-[85] bg-[#03060F]/95 backdrop-blur-3xl flex flex-col justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-8 animate-fade-up overflow-hidden">
      {/* Ambient Mood Aurora Glow behind Core */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[680px] h-[680px] rounded-full blur-[150px] opacity-35 transition-all duration-700"
        style={{
          background:
            effectivePhase === "listening"
              ? "radial-gradient(circle, rgba(56,189,248,0.55), rgba(99,102,241,0.18) 55%, transparent 72%)"
              : effectivePhase === "recalling"
              ? "radial-gradient(circle, rgba(245,158,11,0.55), rgba(167,139,250,0.2) 55%, transparent 72%)"
              : "radial-gradient(circle, rgba(52,211,153,0.42), rgba(56,189,248,0.2) 55%, transparent 72%)",
        }}
      />

      {/* Top Call Status Header */}
      <header className="relative z-10 max-w-4xl w-full mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-medium">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-300" />
            </span>
            <span>Live Voice</span>
            <span className="font-mono text-emerald-300/90 tabular-nums">{mm}:{ss}</span>
          </div>
          {voiceEngine && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] text-slate-300">
              <Volume2 className="w-3 h-3 text-amber-300" />
              {voiceEngine === "elevenlabs" ? "Personal Cloned Voice" : "Natural Browser Voice"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Speech Recognition Language Pill */}
          <div className="inline-flex p-1 rounded-full bg-white/[0.04] border border-white/[0.09] text-[11px]">
            {(
              [
                { code: "en-US", label: "EN" },
                { code: "vi-VN", label: "VI" },
              ] as const
            ).map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => onChangeSpeechLang(l.code)}
                className={`h-7 px-3 rounded-full font-semibold transition ${
                  speechLang === l.code ? "bg-sky-500/25 text-white border border-sky-400/35" : "text-slate-400 hover:text-white"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-slate-300 hover:text-white transition"
            aria-label="Close live voice mode"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Center Stage: Giant Audio-Reactive NeuralCore + Live Captions */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center max-w-3xl w-full mx-auto text-center py-2 sm:py-4 space-y-3 sm:space-y-5 min-h-0">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] text-xs text-amber-200">
            <MoodAuraIcon mood={mood} className="w-3.5 h-3.5" />
            <span>{MOOD_LABELS[mood] || "Calm"}</span>
          </div>
          <h2 className="font-display text-xl sm:text-3xl font-bold text-white tracking-tight mt-1 px-2">
            {agent.full_name}
          </h2>
          <p className="text-xs text-sky-300 font-medium">{statusText}</p>
        </div>

        {/* Interactive Clickable 3D Sphere */}
        <button
          type="button"
          onClick={handleCentralAction}
          className="group relative rounded-full focus:outline-none cursor-pointer transition-transform active:scale-[0.98]"
          title={effectivePhase === "speaking" ? "Tap to interrupt and speak" : "Tap to speak or finish sentence"}
        >
          <NeuralCore
            mood={mood}
            hue={agent.avatar_hue}
            state={effectivePhase}
            audioLevel={effectivePhase === "listening" ? audioLevel : 0}
            size={compactScreen ? 204 : 286}
          />
        </button>

        {/* Real-Time 18-Bar Spectrum Visualizer */}
        <LiveEqualizer
          level={effectivePhase === "listening" ? audioLevel : 0}
          active={effectivePhase !== "idle"}
          mode={effectivePhase}
        />

        {/* Live Subtitles & Recalled Memory Chips */}
        <div className="w-full max-w-2xl space-y-2.5 min-h-[72px] sm:min-h-[96px]">
          {!srSupported ? (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-4 text-xs text-amber-200">
              Live speech recognition requires Chrome or Edge. Switch back to text chat or open this page in Chrome.
            </div>
          ) : liveTranscript ? (
            <div className="rounded-2xl bg-sky-500/[0.1] border border-sky-400/30 px-5 py-3.5 text-sm text-white leading-relaxed animate-fade-up">
              <span className="text-[11px] uppercase tracking-wider text-sky-300 block mb-1">You are saying</span>
              “{liveTranscript}”
            </div>
          ) : streamText || lastAssistantReply ? (
            <div className="rounded-2xl bg-[#070C1A]/85 border border-white/[0.1] px-5 py-3.5 text-sm text-slate-100 leading-relaxed max-h-36 overflow-y-auto">
              {lastUserSpoken && (
                <div className="text-[11px] text-slate-400 mb-1.5 truncate">You asked: “{lastUserSpoken}”</div>
              )}
              <div>{streamText || lastAssistantReply}</div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Speak naturally — your words appear live and {agent.full_name} will reply aloud.
            </p>
          )}

          {activeRecall.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-300/90 mr-1">
                <SynapseMemoryIcon className="w-3.5 h-3.5" /> Recalled:
              </span>
              {activeRecall.slice(0, 3).map((r) => (
                <span
                  key={r.memory_id}
                  className="px-2.5 py-1 rounded-full bg-white/[0.04] border border-amber-400/20 text-[11px] text-slate-200 max-w-[220px] truncate"
                >
                  {r.title}
                </span>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Bottom Studio Call Controls */}
      <footer className="relative z-10 max-w-xl w-full mx-auto flex flex-wrap items-center justify-center gap-2 sm:gap-3 pb-1 shrink-0">
        <button
          type="button"
          onClick={toggleMute}
          className={`h-12 w-12 inline-flex items-center justify-center rounded-full border transition ${
            muted
              ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
              : "bg-white/[0.06] border-white/[0.12] text-slate-200 hover:bg-white/[0.12]"
          }`}
          title={muted ? "Unmute microphone" : "Mute microphone"}
        >
          {muted ? <MicOff className="w-5 h-5" /> : <VoiceMicOrbIcon className="w-5 h-5" active={effectivePhase === "listening"} />}
        </button>

        <button
          type="button"
          disabled={effectivePhase === "recalling"}
          onClick={handleCentralAction}
          className={`h-12 px-5 sm:px-6 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition whitespace-nowrap disabled:opacity-50 ${
            effectivePhase === "listening"
              ? "bg-sky-500/25 border border-sky-400/60 text-white shadow-[0_0_28px_rgba(56,189,248,0.4)]"
              : effectivePhase === "speaking"
              ? "bg-amber-400/20 border border-amber-400/50 text-amber-100 hover:bg-amber-400/30"
              : "btn-luminous text-white"
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>
            {effectivePhase === "listening"
              ? "Done Speaking"
              : effectivePhase === "speaking"
              ? "Interrupt"
              : effectivePhase === "recalling"
              ? "Thinking..."
              : "Tap to Speak"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setHandsFree((v) => !v)}
          className={`h-12 px-3.5 sm:px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition whitespace-nowrap ${
            handsFree
              ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-200"
              : "bg-white/[0.04] border-white/[0.1] text-slate-400 hover:text-white"
          }`}
          title="Automatically listen again after the agent finishes speaking"
        >
          <Radio className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{handsFree ? "Hands-Free On" : "Manual"}</span>
          <span className="sm:hidden">{handsFree ? "Auto" : "Manual"}</span>
        </button>

        {lastAssistantReply && effectivePhase !== "speaking" && (
          <button
            type="button"
            onClick={replayLast}
            className="h-12 w-12 inline-flex items-center justify-center rounded-full bg-white/[0.06] border border-white/[0.12] text-slate-300 hover:text-white hover:bg-white/[0.12] transition"
            title="Replay last reply"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="h-12 w-12 inline-flex items-center justify-center rounded-full bg-rose-500/85 hover:bg-rose-500 text-white shadow-[0_0_24px_rgba(244,63,94,0.45)] transition"
          title="End voice conversation"
          aria-label="End voice conversation"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </footer>
    </div>,
    document.body
  );
}
