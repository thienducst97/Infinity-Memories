import { useMemo, useState } from "react";
import type { Memory } from "../lib/types";
import { SCOPE_LABELS } from "../lib/labels";
import { SynapseMemoryIcon } from "./BrandIcons";

const TONE_COLOR: Record<string, string> = {
  nostalgic: "#F59E0B",
  warm: "#FB7185",
  joyful: "#34D399",
  proud: "#FBBF24",
  calm: "#38BDF8",
  reflective: "#A78BFA",
  humorous: "#F472B6",
  bittersweet: "#C084FC",
};

const BG_STARS = Array.from({ length: 65 }, (_, i) => ({
  x: ((i * 137.5) % 740) + 10,
  y: ((i * 73.1) % 380) + 10,
  r: 0.5 + (i % 3) * 0.45,
  op: 0.15 + (i % 4) * 0.12,
}));

export function MemoryConstellation({
  memories,
  selectedId,
  onSelect,
  isExpert = false,
}: {
  memories: Memory[];
  selectedId?: number | null;
  onSelect: (m: Memory) => void;
  isExpert?: boolean;
}) {
  const [hovered, setHovered] = useState<Memory | null>(null);

  const nodes = useMemo(() => {
    const W = 760;
    const H = 400;
    const cx = W / 2;
    const cy = H / 2;
    return memories.map((m, i) => {
      const golden = i * 2.399963229728653;
      const dist = 48 + Math.sqrt(i + 1) * 48;
      const x = Math.max(54, Math.min(W - 54, cx + Math.cos(golden) * dist * 1.48));
      const y = Math.max(46, Math.min(H - 46, cy + Math.sin(golden) * dist * 0.78));
      return {
        m,
        x,
        y,
        r: 4.5 + m.importance * 0.55,
        color: TONE_COLOR[m.emotional_tone] || "#38BDF8",
      };
    });
  }, [memories]);

  const links = useMemo(() => {
    const out: { x1: number; y1: number; x2: number; y2: number; color: string; key: string }[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (nodes[i].m.category === nodes[j].m.category) {
          out.push({
            x1: nodes[i].x,
            y1: nodes[i].y,
            x2: nodes[j].x,
            y2: nodes[j].y,
            color: nodes[i].color,
            key: `${nodes[i].m.id}-${nodes[j].m.id}`,
          });
        }
      }
    }
    return out.slice(0, 70);
  }, [nodes]);

  if (memories.length === 0) {
    return (
      <div className="surface-panel rounded-3xl p-12 text-center">
        <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-400/20 flex items-center justify-center mx-auto mb-3">
          <SynapseMemoryIcon className="w-6 h-6" />
        </div>
        <div className="font-display font-semibold text-white">Your memory sky is waiting for its first star</div>
        <p className="text-xs text-slate-400 mt-1">
          Add a story on the left or try the Guided Interview to light up your sky of memories.
        </p>
      </div>
    );
  }

  return (
    <div className="surface-elevated rounded-3xl p-4 relative overflow-hidden">
      <div className="flex items-center justify-between mb-3 px-1">
        <div className="flex items-center gap-2 text-xs font-medium text-sky-300">
          <SynapseMemoryIcon className="w-4 h-4" />
          <span>
            {isExpert ? "Knowledge Constellation" : "Memory Constellation"} · {memories.length}{" "}
            {isExpert ? (memories.length === 1 ? "note" : "notes") : memories.length === 1 ? "story" : "stories"}
          </span>
        </div>
        <span className="text-[11px] text-slate-400">Tap any star to inspect or edit</span>
      </div>

      <div className="relative rounded-2xl overflow-hidden border border-slate-800/80 bg-[#040712]">
        <img
          src="/art/hero-cosmos.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none select-none"
        />
        <svg viewBox="0 0 760 400" className="relative z-10 w-full h-[240px] sm:h-[360px]">
          <defs>
            <filter id="star-glow-pro">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <circle cx="380" cy="200" r="95" fill="none" stroke="rgba(148,163,184,0.08)" strokeDasharray="3 6" />
          <circle cx="380" cy="200" r="165" fill="none" stroke="rgba(148,163,184,0.06)" strokeDasharray="3 8" />
          <circle cx="380" cy="200" r="245" fill="none" stroke="rgba(56,189,248,0.06)" />

          {BG_STARS.map((s, idx) => (
            <circle key={idx} cx={s.x} cy={s.y} r={s.r} fill="#E2E8F0" opacity={s.op} />
          ))}

          {links.map((l) => (
            <line
              key={l.key}
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke={l.color}
              strokeOpacity="0.24"
              strokeWidth="1"
            />
          ))}

          {nodes.map((n) => {
            const active = selectedId === n.m.id || hovered?.id === n.m.id;
            return (
              <g
                key={n.m.id}
                role="button"
                tabIndex={0}
                aria-label={n.m.title}
                className="cursor-pointer outline-none"
                onMouseEnter={() => setHovered(n.m)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(n.m)}
                onBlur={() => setHovered(null)}
                onClick={() => onSelect(n.m)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(n.m);
                  }
                }}
              >
                <circle cx={n.x} cy={n.y} r={n.r + 14} fill="transparent" />
                {active && (
                  <circle cx={n.x} cy={n.y} r={n.r + 12} fill="none" stroke={n.color} strokeOpacity={0.55} strokeWidth="1.2" />
                )}
                <circle cx={n.x} cy={n.y} r={n.r + 7} fill={n.color} opacity={active ? 0.25 : 0.12} />
                <circle cx={n.x} cy={n.y} r={n.r} fill={n.color} filter="url(#star-glow-pro)" />
                <circle cx={n.x} cy={n.y} r={Math.max(1.8, n.r * 0.36)} fill="#FFFFFF" opacity={0.9} />
                <text
                  x={n.x}
                  y={n.y + n.r + 16}
                  textAnchor="middle"
                  fill={active ? "#FFFFFF" : "#CBD5E1"}
                  fontSize="10.5"
                  fontWeight={active ? "600" : "400"}
                  className="select-none"
                >
                  {n.m.title.length > 24 ? n.m.title.slice(0, 24) + "…" : n.m.title}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Fixed-height preview bar so hovering stars never shifts page layout */}
      <div className="mt-3 min-h-[58px] px-4 py-2.5 rounded-2xl bg-slate-950/85 border border-white/[0.08] text-xs flex items-center justify-between gap-4">
        {hovered ? (
          <>
            <div className="min-w-0">
              <div className="font-semibold text-white truncate">
                {hovered.title}{" "}
                {hovered.timeframe && <span className="text-amber-300 font-normal">({hovered.timeframe})</span>}
              </div>
              <div className="text-slate-400 mt-0.5 line-clamp-1">{hovered.summary}</div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-sky-500/10 border border-sky-400/25 text-sky-200 text-[11px] shrink-0">
              {SCOPE_LABELS[hovered.privacy_scope] || hovered.privacy_scope}
            </span>
          </>
        ) : (
          <span className="text-slate-500 text-[11px]">
            Hover a star to preview · Click to read, edit, or delete
          </span>
        )}
      </div>
    </div>
  );
}
