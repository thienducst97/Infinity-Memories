import { useEffect, useRef } from "react";

interface Star {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
  hue: "sky" | "amber" | "indigo";
}

/**
 * AmbientBackdrop renders a vivid, GPU-light global atmospheric backdrop across the entire app:
 * - Animated aurora light fields (cyan, indigo, warm amber)
 * - Subtle architectural horizon grid with radial spotlight mask
 * - Live interactive starfield & synaptic constellation threads on canvas
 */
export function AmbientBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = Math.min(72, Math.max(36, Math.floor((width * height) / 26000)));
    const hues: Star["hue"][] = ["sky", "sky", "indigo", "amber"];
    const stars: Star[] = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.22,
      vy: (Math.random() - 0.5) * 0.18 - 0.04,
      r: 0.9 + Math.random() * 1.7,
      alpha: 0.35 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
      hue: hues[i % hues.length],
    }));

    const mouse = { x: width * 0.5, y: height * 0.35, active: false };
    const onMove = (e: MouseEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
    };
    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", onMove, { passive: true });

    let raf = 0;
    let t = 0;
    const draw = () => {
      t += 0.014;
      ctx.clearRect(0, 0, width, height);

      // Update positions & draw faint constellation connections
      const linkDist = 145;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.x += s.vx;
        s.y += s.vy;
        if (s.x < -20) s.x = width + 20;
        if (s.x > width + 20) s.x = -20;
        if (s.y < -20) s.y = height + 20;
        if (s.y > height + 20) s.y = -20;
      }

      for (let i = 0; i < stars.length; i++) {
        const a = stars[i];
        for (let j = i + 1; j < stars.length; j++) {
          const b = stars[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < linkDist) {
            const op = (1 - dist / linkDist) * 0.14;
            ctx.strokeStyle =
              a.hue === "amber" || b.hue === "amber"
                ? `rgba(251, 191, 36, ${op})`
                : `rgba(56, 189, 248, ${op})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        // Subtle link to cursor for living presence feel
        if (mouse.active) {
          const md = Math.hypot(a.x - mouse.x, a.y - mouse.y);
          if (md < 180) {
            const op = (1 - md / 180) * 0.24;
            ctx.strokeStyle = `rgba(125, 211, 252, ${op})`;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(mouse.x, mouse.y);
            ctx.stroke();
          }
        }
      }

      // Draw luminous particles
      for (const s of stars) {
        const pulse = 0.65 + 0.35 * Math.sin(t * 1.4 + s.phase);
        const a = s.alpha * pulse;
        const color =
          s.hue === "amber"
            ? `rgba(251, 191, 36, ${a})`
            : s.hue === "indigo"
            ? `rgba(167, 139, 250, ${a})`
            : `rgba(125, 211, 252, ${a})`;

        // Soft halo
        const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 4.5);
        grad.addColorStop(0, color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 4.5, 0, Math.PI * 2);
        ctx.fill();

        // Crisp core star
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, a + 0.25)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none" aria-hidden="true">
      {/* Top atmospheric horizon beam */}
      <div
        className="absolute -top-44 left-1/2 -translate-x-1/2 w-[1200px] h-[520px] rounded-full blur-[120px] opacity-40"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(56,189,248,0.42) 0%, rgba(99,102,241,0.24) 45%, transparent 72%)",
        }}
      />

      {/* Animated drifting aurora nebulae */}
      <div
        className="aurora-orb-a absolute -top-24 -left-24 w-[620px] h-[620px] rounded-full blur-[130px] opacity-35"
        style={{
          background: "radial-gradient(circle, rgba(56,189,248,0.48) 0%, rgba(56,189,248,0.08) 55%, transparent 72%)",
        }}
      />
      <div
        className="aurora-orb-b absolute top-[22%] -right-32 w-[680px] h-[680px] rounded-full blur-[140px] opacity-30"
        style={{
          background: "radial-gradient(circle, rgba(139,92,246,0.45) 0%, rgba(99,102,241,0.12) 55%, transparent 72%)",
        }}
      />
      <div
        className="aurora-orb-c absolute -bottom-36 left-[28%] w-[640px] h-[520px] rounded-full blur-[140px] opacity-28"
        style={{
          background: "radial-gradient(circle, rgba(245,158,11,0.42) 0%, rgba(234,88,12,0.08) 55%, transparent 72%)",
        }}
      />

      {/* Crisp global futuristic grid with radial vignette */}
      <div
        className="absolute inset-0 global-neural-grid opacity-70"
        style={{
          maskImage: "radial-gradient(ellipse 85% 75% at 50% 25%, black 25%, transparent 88%)",
          WebkitMaskImage: "radial-gradient(ellipse 85% 75% at 50% 25%, black 25%, transparent 88%)",
        }}
      />

      {/* Live interactive particle constellation canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full opacity-80" />
    </div>
  );
}
