import React from "react";

export function InfinityBrandMark({ className = "w-9 h-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="im-grad-main" x1="8" y1="12" x2="56" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="50%" stopColor="#A78BFA" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <radialGradient id="im-core-glow" cx="32" cy="32" r="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="#060A16" stroke="url(#im-grad-main)" strokeOpacity="0.45" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="22" fill="url(#im-core-glow)" />
      {/* Outer delicate orbital ring */}
      <ellipse cx="32" cy="32" rx="22" ry="9" transform="rotate(-24 32 32)" stroke="#38BDF8" strokeOpacity="0.28" strokeWidth="1" />
      {/* Sculpted Infinity Mobius Path */}
      <path
        d="M14.5 32C14.5 25.8 19.2 21.5 24.4 21.5C29.8 21.5 32.5 26.8 35.4 32C38.3 37.2 41 42.5 46.4 42.5C51.6 42.5 56.3 38.2 56.3 32C56.3 25.8 51.6 21.5 46.4 21.5C41 21.5 38.3 26.8 35.4 32C32.5 37.2 29.8 42.5 24.4 42.5C19.2 42.5 14.5 38.2 14.5 32Z"
        transform="translate(-3.4 0)"
        stroke="url(#im-grad-main)"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Central Luminous Soul Spark */}
      <circle cx="32" cy="32" r="3.4" fill="#FFFFFF" />
      <circle cx="21" cy="32" r="1.8" fill="#38BDF8" />
      <circle cx="43" cy="32" r="1.8" fill="#F59E0B" />
    </svg>
  );
}

export function SynapseMemoryIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="12" stroke="#38BDF8" strokeOpacity="0.3" strokeWidth="1.2" strokeDasharray="3 3" />
      <circle cx="16" cy="16" r="7.5" stroke="#A78BFA" strokeOpacity="0.55" strokeWidth="1.4" />
      <path d="M16 4V8.5M16 23.5V28M4 16H8.5M23.5 16H28" stroke="#38BDF8" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="16" cy="16" r="3" fill="#38BDF8" />
      <circle cx="23.5" cy="9.5" r="2" fill="#F59E0B" />
      <circle cx="8.5" cy="22.5" r="1.8" fill="#A78BFA" />
    </svg>
  );
}

export function VoiceWaveIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="13" width="2.6" height="6" rx="1.3" fill="#F59E0B" fillOpacity="0.6" />
      <rect x="9.5" y="8" width="2.6" height="16" rx="1.3" fill="#F59E0B" />
      <rect x="15" y="4.5" width="2.6" height="23" rx="1.3" fill="#38BDF8" />
      <rect x="20.5" y="9" width="2.6" height="14" rx="1.3" fill="#A78BFA" />
      <rect x="26" y="12.5" width="2.6" height="7" rx="1.3" fill="#A78BFA" fillOpacity="0.6" />
    </svg>
  );
}

export function SoulAnchorIcon({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path
        d="M16 3L27 9.2V22.8L16 29L5 22.8V9.2L16 3Z"
        stroke="#34D399"
        strokeWidth="1.5"
        fill="#34D399"
        fillOpacity="0.08"
      />
      <path d="M16 8.5L22 12V20L16 23.5L10 20V12L16 8.5Z" stroke="#38BDF8" strokeWidth="1.3" />
      <circle cx="16" cy="16" r="2.6" fill="#34D399" />
    </svg>
  );
}

/** Official Nervos Network (CKB) Token Mark — exact logoMark geometry from nervos.org */
export function CKBTokenIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="22.5" fill="#3CC68A" stroke="#6EE7B7" strokeOpacity="0.45" strokeWidth="1.2" />
      <g transform="translate(13 13.07) scale(0.10593)" fill="#06080B">
        <polygon points="0 0 0 206.318 53.151 206.318 53.151 93.897 93.896 93.897 0 0" />
        <polygon points="154.525 0 154.525 112.422 113.781 112.422 207.676 206.318 207.676 0 154.525 0" />
      </g>
    </svg>
  );
}

/** Official Sapa USD (SUSD) Token Seal — exact SVG mark from susd.truthixify.dev/seal.svg */
export function SUSDTokenIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <path
        fill="#0F6A46"
        stroke="#34D399"
        strokeOpacity="0.4"
        strokeWidth="1"
        d="M14 2h20l12 12v20L34 46H14L2 34V14Z"
      />
      <g stroke="#FFFFFF" fill="none">
        <path strokeWidth="1.2" strokeOpacity="0.9" d="M15 6h18l9 9v18l-9 9H15l-9-9V15Z" />
        <path
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M31 17h-9l-5 5 4 3h7l3 3-5 5h-9m8-21-3 24"
        />
      </g>
    </svg>
  );
}

export function TierCrestIcon({ tierId, className = "w-8 h-8" }: { tierId: string; className?: string }) {
  if (tierId === "eternal") {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="crest-gold" x1="4" y1="4" x2="36" y2="36">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="50%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <path d="M20 3L34 11V29L20 37L6 29V11L20 3Z" fill="#F59E0B" fillOpacity="0.12" stroke="url(#crest-gold)" strokeWidth="1.6" />
        <path d="M12.5 20C12.5 17 14.8 15 17.3 15C20 15 21.5 18 22.8 20C24.1 22 25.5 25 28.2 25C30.7 25 33 23 33 20C33 17 30.7 15 28.2 15C25.5 15 24.1 18 22.8 20C21.5 22 20 25 17.3 25C14.8 25 12.5 23 12.5 20Z" transform="translate(-2.75 0)" stroke="url(#crest-gold)" strokeWidth="2.2" />
      </svg>
    );
  }
  if (tierId === "seeker") {
    return (
      <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
        <rect x="6" y="6" width="28" height="28" rx="9" transform="rotate(45 20 20)" fill="#38BDF8" fillOpacity="0.12" stroke="#38BDF8" strokeWidth="1.5" />
        <circle cx="20" cy="20" r="5" stroke="#A78BFA" strokeWidth="1.8" />
        <circle cx="20" cy="20" r="2" fill="#38BDF8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <circle cx="20" cy="20" r="14" stroke="#94A3B8" strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3 3" />
      <circle cx="20" cy="20" r="7.5" fill="#94A3B8" fillOpacity="0.12" stroke="#CBD5E1" strokeWidth="1.5" />
      <circle cx="20" cy="20" r="2.2" fill="#E2E8F0" />
    </svg>
  );
}

export function LiveWaveform({ active = false, color = "bg-sky-400" }: { active?: boolean; color?: string }) {
  return (
    <span className="inline-flex items-center gap-[2.5px] h-3.5" aria-hidden="true">
      {[0, 0.18, 0.35, 0.12, 0.28].map((delay, idx) => (
        <span
          key={idx}
          className={`w-[2.5px] rounded-full ${color} ${active ? "wave-bar h-full" : "h-1.5 opacity-40"}`}
          style={active ? { animationDelay: `${delay}s` } : undefined}
        />
      ))}
    </span>
  );
}

/** Custom Live Voice Conversation emblem — luminous studio waveform inside acoustic arc */
export function LiveVoiceCallIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <circle cx="14" cy="14" r="12.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.2" />
      <rect x="6.5" y="11.5" width="2.2" height="5" rx="1.1" fill="currentColor" fillOpacity="0.65" />
      <rect x="10.2" y="8" width="2.2" height="12" rx="1.1" fill="currentColor" />
      <rect x="13.9" y="5.5" width="2.2" height="17" rx="1.1" fill="#FBBF24" />
      <rect x="17.6" y="8.5" width="2.2" height="11" rx="1.1" fill="currentColor" />
      <rect x="21.3" y="11.5" width="2.2" height="5" rx="1.1" fill="currentColor" fillOpacity="0.65" />
    </svg>
  );
}

/** Custom Studio Microphone Orb icon */
export function VoiceMicOrbIcon({ className = "w-5 h-5", active = false }: { className?: string; active?: boolean }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect
        x="10.5"
        y="4.5"
        width="7"
        height="11.5"
        rx="3.5"
        stroke="currentColor"
        strokeWidth="1.7"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.28 : 0}
      />
      <path
        d="M7 13.5C7 17.366 10.134 20.5 14 20.5C17.866 20.5 21 17.366 21 13.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path d="M14 20.5V24M10.5 24H17.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

/** Custom Luminous Impulse Send Icon */
export function ChatSendSparkIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M21 3.5L10.5 14M21 3.5L14.5 21L10.5 14L3 10L21 3.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.16"
      />
    </svg>
  );
}

/** Custom Emotional Mood Aura Gem */
export function MoodAuraIcon({ mood = "calm", className = "w-3.5 h-3.5" }: { mood?: string; className?: string }) {
  const colorMap: Record<string, string> = {
    calm: "#38BDF8",
    warm: "#FB923C",
    nostalgic: "#F59E0B",
    joyful: "#34D399",
    proud: "#FBBF24",
    reflective: "#A78BFA",
    humorous: "#F472B6",
    bittersweet: "#C084FC",
  };
  const c = colorMap[mood] || "#38BDF8";
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke={c} strokeOpacity="0.4" strokeWidth="1.2" />
      <path d="M8 2.8L9.6 6.4L13.2 8L9.6 9.6L8 13.2L6.4 9.6L2.8 8L6.4 6.4L8 2.8Z" fill={c} />
    </svg>
  );
}

/** Real-time 18-bar audio-reactive visualizer for Live Voice Mode */
export function LiveEqualizer({
  level = 0,
  active = false,
  mode = "idle",
}: {
  level?: number;
  active?: boolean;
  mode?: "idle" | "listening" | "recalling" | "speaking";
}) {
  const weights = [0.28, 0.42, 0.58, 0.72, 0.85, 0.96, 1, 0.92, 0.84, 0.84, 0.92, 1, 0.96, 0.85, 0.72, 0.58, 0.42, 0.28];
  const barColor =
    mode === "listening"
      ? "from-sky-300 via-cyan-400 to-indigo-400"
      : mode === "recalling"
      ? "from-amber-300 via-orange-400 to-amber-500"
      : mode === "speaking"
      ? "from-emerald-300 via-sky-300 to-amber-300"
      : "from-slate-500 to-slate-600";

  return (
    <div className="flex items-center justify-center gap-1.5 h-12" aria-hidden="true">
      {weights.map((w, i) => {
        const dyn = active
          ? Math.max(
              14,
              Math.min(
                100,
                Math.round((0.18 + Math.max(level, mode === "speaking" ? 0.42 : mode === "recalling" ? 0.35 : 0.16) * 0.95) * w * 100)
              )
            )
          : 14;
        return (
          <span
            key={i}
            className={`w-[3px] rounded-full bg-gradient-to-t ${barColor} transition-[height] duration-100 ${
              active && level < 0.05 ? "wave-bar" : ""
            }`}
            style={{
              height: `${dyn}%`,
              animationDelay: `${(i % 6) * 0.11}s`,
            }}
          />
        );
      })}
    </div>
  );
}

/* ============================================================================
 * Bespoke Dual-Tone Feature & Navigation Emblems (Unified 24x24 Visual Grid)
 * ============================================================================ */

/** Living Memory Emblem — Amber celestial memory star inside a delicate orbit */
export function LivingMemoryEmblem({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" stroke="#F59E0B" strokeOpacity="0.34" strokeWidth="1.3" strokeDasharray="2.5 2.5" />
      <path
        d="M12 3.8L14.2 9.4L19.8 11.6L14.2 13.8L12 19.4L9.8 13.8L4.2 11.6L9.8 9.4L12 3.8Z"
        fill="#F59E0B"
        fillOpacity="0.22"
        stroke="#FBBF24"
        strokeWidth="1.45"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11.6" r="1.9" fill="#FEF3C7" />
      <circle cx="18.2" cy="6.2" r="1.15" fill="#38BDF8" />
    </svg>
  );
}

/** Domain Expert Emblem — Precision faceted mastery prism with neural core */
export function DomainExpertEmblem({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.8L20 7.4V16.6L12 21.2L4 16.6V7.4L12 2.8Z"
        fill="#38BDF8"
        fillOpacity="0.14"
        stroke="#38BDF8"
        strokeWidth="1.45"
        strokeLinejoin="round"
      />
      <path
        d="M12 2.8V12M12 12L20 7.4M12 12L4 7.4M12 12V21.2"
        stroke="#A78BFA"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="2.4" fill="#38BDF8" stroke="#E0F2FE" strokeWidth="0.9" />
    </svg>
  );
}

/** Revenue Split & Plans Emblem — Dual-arc 80/20 atomic split coin */
export function RevenueSplitIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#F59E0B" fillOpacity="0.08" />
      <path
        d="M12 3A9 9 0 1 1 3.8 15.7"
        stroke="#34D399"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M3.4 11.4A9 9 0 0 1 9.5 3.4"
        stroke="#F59E0B"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M12 7.2L15.6 12L12 16.8L8.4 12L12 7.2Z"
        fill="#FBBF24"
        fillOpacity="0.22"
        stroke="#FBBF24"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="1.4" fill="#FEF3C7" />
    </svg>
  );
}

/** My Studio Hub Emblem — Futuristic 2x2 sanctuary grid with glowing active core */
export function StudioHubIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="2.2" fill="#38BDF8" fillOpacity="0.2" stroke="#38BDF8" strokeWidth="1.45" />
      <rect x="13.3" y="3.5" width="7.2" height="7.2" rx="2.2" fill="#A78BFA" fillOpacity="0.14" stroke="#A78BFA" strokeOpacity="0.8" strokeWidth="1.45" />
      <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="2.2" fill="#A78BFA" fillOpacity="0.14" stroke="#94A3B8" strokeOpacity="0.75" strokeWidth="1.45" />
      <rect x="13.3" y="13.3" width="7.2" height="7.2" rx="2.2" fill="#F59E0B" fillOpacity="0.22" stroke="#FBBF24" strokeWidth="1.45" />
      <circle cx="7.1" cy="7.1" r="1.2" fill="#E0F2FE" />
    </svg>
  );
}

/** Explore Orbit Emblem — Celestial astrolabe compass */
export function ExploreOrbitIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.8" fill="#38BDF8" fillOpacity="0.08" stroke="#38BDF8" strokeOpacity="0.65" strokeWidth="1.4" />
      <path
        d="M15.8 8.2L13.7 13.7L8.2 15.8L10.3 10.3L15.8 8.2Z"
        fill="#F59E0B"
        fillOpacity="0.25"
        stroke="#FBBF24"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="1.3" fill="#FFFFFF" />
    </svg>
  );
}

/** Admin Vault Shield Emblem — Sculpted obsidian-amber RBAC security crest */
export function AdminVaultShieldIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2.8L19.5 5.8V11.6C19.5 16.2 16.3 19.8 12 21.4C7.7 19.8 4.5 16.2 4.5 11.6V5.8L12 2.8Z"
        fill="#F59E0B"
        fillOpacity="0.14"
        stroke="#FBBF24"
        strokeWidth="1.45"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.5L15 10.8L12 14.8L9 10.8L12 7.5Z"
        fill="#38BDF8"
        fillOpacity="0.3"
        stroke="#38BDF8"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10.9" r="1.1" fill="#FFFFFF" />
    </svg>
  );
}

/** Soul Profile & Tone Emblem — Identity resonance silhouette with harmonic wave */
export function SoulProfileIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="8.2" r="3.4" fill="#38BDF8" fillOpacity="0.2" stroke="#38BDF8" strokeWidth="1.45" />
      <path
        d="M5.5 19.2C6.4 15.8 8.9 14.2 12 14.2C15.1 14.2 17.6 15.8 18.5 19.2"
        stroke="#A78BFA"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M18.2 6.8C19.6 8 19.6 10.2 18.2 11.4" stroke="#FBBF24" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M5.8 6.8C4.4 8 4.4 10.2 5.8 11.4" stroke="#FBBF24" strokeOpacity="0.65" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

/** Relationships & Key People Emblem — Dual constellation nodes joined by bond arc */
export function RelationshipsBondIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="8.6" cy="9" r="2.9" fill="#A78BFA" fillOpacity="0.22" stroke="#A78BFA" strokeWidth="1.4" />
      <circle cx="16.2" cy="9.8" r="2.4" fill="#38BDF8" fillOpacity="0.22" stroke="#38BDF8" strokeWidth="1.4" />
      <path d="M3.8 18.8C4.5 15.8 6.4 14.4 8.8 14.4C11.2 14.4 13.1 15.8 13.8 18.8" stroke="#A78BFA" strokeWidth="1.45" strokeLinecap="round" />
      <path d="M14.2 15.1C15.1 14.7 16 14.6 16.9 14.7C18.6 15 19.8 16.2 20.3 18.4" stroke="#38BDF8" strokeWidth="1.45" strokeLinecap="round" />
      <path d="M11.6 7.4C12.5 6.8 13.6 6.8 14.4 7.4" stroke="#FBBF24" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/** AI & Infrastructure Telemetry Engine Emblem */
export function TelemetryEngineIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="3" fill="#6366F1" fillOpacity="0.18" stroke="#A78BFA" strokeWidth="1.45" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1.2" fill="#38BDF8" fillOpacity="0.35" stroke="#38BDF8" strokeWidth="1.2" />
      <path
        d="M9.5 3V6M14.5 3V6M9.5 18V21M14.5 18V21M3 9.5H6M3 14.5H6M18 9.5H21M18 14.5H21"
        stroke="#34D399"
        strokeOpacity="0.75"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Web3 Vault Wallet Emblem — Beveled hardware wallet card with CKB emerald clasp */
export function WalletVaultIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="5.5" width="18" height="13.5" rx="3.2" fill="#38BDF8" fillOpacity="0.12" stroke="#38BDF8" strokeWidth="1.45" />
      <path d="M5.5 5.5V4.4C5.5 3.6 6.2 3 7 3H16.5" stroke="#A78BFA" strokeOpacity="0.7" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="14.2" y="10.2" width="6.8" height="4.2" rx="1.6" fill="#060B18" stroke="#34D399" strokeWidth="1.3" />
      <circle cx="16.5" cy="12.3" r="1.15" fill="#34D399" />
    </svg>
  );
}
