import React, { useRef, useState } from "react";

interface Props extends React.HTMLAttributes<HTMLDivElement> {
  glowColor?: string;
  variant?: "panel" | "elevated" | "amber";
}

export function SpotlightCard({
  children,
  className = "",
  glowColor = "rgba(56, 189, 248, 0.16)",
  variant = "panel",
  ...rest
}: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; visible: boolean }>({ x: 0, y: 0, visible: false });

  const surface =
    variant === "elevated" ? "surface-elevated" : variant === "amber" ? "surface-amber" : "surface-panel";

  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        const rect = ref.current?.getBoundingClientRect();
        if (!rect) return;
        setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, visible: true });
      }}
      onMouseLeave={() => setPos((p) => ({ ...p, visible: false }))}
      className={`relative overflow-hidden ${surface} ${className}`}
      {...rest}
    >
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300"
        style={{
          opacity: pos.visible ? 1 : 0,
          background: `radial-gradient(420px circle at ${pos.x}px ${pos.y}px, ${glowColor}, transparent 65%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}
