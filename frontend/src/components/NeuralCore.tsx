import { useEffect, useRef } from "react";

interface Props {
  mood?: string;
  hue?: string;
  state?: "idle" | "recalling" | "speaking" | "listening";
  size?: number;
  audioLevel?: number; // 0..1 live microphone or voice cadence amplitude
  speedScale?: number; // multiplier for rotation/breathing pace (default 1)
}

type RGB = [number, number, number];

const PALETTE: Record<string, [RGB, RGB]> = {
  calm: [[56, 189, 248], [129, 140, 248]],
  warm: [[251, 146, 60], [251, 113, 133]],
  nostalgic: [[245, 158, 11], [167, 139, 250]],
  joyful: [[52, 211, 153], [56, 189, 248]],
  proud: [[251, 191, 36], [56, 189, 248]],
  reflective: [[129, 140, 248], [45, 212, 191]],
  humorous: [[244, 114, 182], [56, 189, 248]],
  bittersweet: [[192, 132, 252], [251, 113, 133]],
  amber: [[245, 158, 11], [251, 146, 60]],
  violet: [[167, 139, 250], [192, 132, 252]],
  cyan: [[56, 189, 248], [34, 211, 238]],
  emerald: [[52, 211, 153], [56, 189, 248]],
};

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function rgbStr(c: RGB, alpha: number) {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
}

// 3D Volumetric Fibonacci Holographic Neural Sphere with smooth mood color transitions,
// geodesic synaptic filaments, gyroscope astrolabe rings, and voice/recall harmonics.
export function NeuralCore({
  mood = "calm",
  hue = "cyan",
  state = "idle",
  size = 240,
  audioLevel = 0,
  speedScale = 1,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ mood, hue, state, audioLevel, speedScale });
  stateRef.current = { mood, hue, state, audioLevel, speedScale };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    // Precompute 3D Fibonacci sphere lattice
    const N = size >= 180 ? 115 : 58;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const basePts = Array.from({ length: N }, (_, i) => {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      return {
        x: Math.cos(theta) * r,
        y,
        z: Math.sin(theta) * r,
        phase: i * 0.43,
        isMajor: i % 9 === 0,
      };
    });

    const curC1: RGB = [...(PALETTE[mood]?.[0] || PALETTE[hue]?.[0] || PALETTE.cyan[0])];
    const curC2: RGB = [...(PALETTE[mood]?.[1] || PALETTE[hue]?.[1] || PALETTE.cyan[1])];

    let raf = 0;
    let t = 0;
    let smoothAmp = 0;
    let lastNow = performance.now();

    const render = (now: number) => {
      // Delta-time normalized to 60fps so 120Hz/144Hz displays never spin faster
      const dtFrames = Math.min(3, Math.max(0.2, (now - lastNow) / 16.6667));
      lastNow = now;

      const st = stateRef.current;
      const target = PALETTE[st.mood] || PALETTE[st.hue] || PALETTE.cyan;
      const colorStep = Math.min(1, 0.045 * dtFrames);
      for (let k = 0; k < 3; k++) {
        curC1[k] = lerp(curC1[k], target[0][k], colorStep);
        curC2[k] = lerp(curC2[k], target[1][k], colorStep);
      }

      const rawAmp =
        st.audioLevel > 0.01
          ? Math.min(1, st.audioLevel)
          : st.state === "speaking"
          ? 0.28 + Math.abs(Math.sin(t * 3.4)) * 0.28
          : st.state === "listening"
          ? 0.16 + Math.abs(Math.sin(t * 2.0)) * 0.12
          : 0;
      smoothAmp = lerp(smoothAmp, rawAmp, Math.min(1, 0.14 * dtFrames));

      const baseSpeed =
        st.state === "recalling"
          ? 0.032
          : st.state === "speaking"
          ? 0.022 + smoothAmp * 0.014
          : st.state === "listening"
          ? 0.018 + smoothAmp * 0.014
          : 0.011;
      t += baseSpeed * st.speedScale * dtFrames;

      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.31;
      const breath =
        1 +
        Math.sin(t * 1.45) * (st.state === "speaking" ? 0.048 : st.state === "recalling" ? 0.065 : 0.024) +
        smoothAmp * 0.11;

      // 1. Deep volumetric halo bloom
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, size * 0.49 * breath);
      halo.addColorStop(0, rgbStr(curC1, 0.36));
      halo.addColorStop(0.42, rgbStr(curC2, 0.14));
      halo.addColorStop(0.76, rgbStr(curC1, 0.04));
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.49 * breath, 0, Math.PI * 2);
      ctx.fill();

      // 2. Precision gyroscope astrolabe rings with traveling comet sparks
      for (let r = 0; r < 2; r++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * (r === 0 ? 0.28 : -0.22) + r * 1.15);
        ctx.scale(1, r === 0 ? 0.34 : 0.44);
        const rr = baseR * (1.28 + r * 0.15) * breath;
        ctx.strokeStyle = rgbStr(r === 0 ? curC1 : curC2, st.state === "recalling" ? 0.45 : 0.24);
        ctx.lineWidth = r === 0 ? 1.1 : 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.stroke();

        // Orbiting light spark on ring
        const sparkAngle = t * (r === 0 ? 0.95 : -0.75);
        const sx = Math.cos(sparkAngle) * rr;
        const sy = Math.sin(sparkAngle) * rr;
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(sx, sy, size >= 180 ? 2.4 : 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 3. Project 3D Fibonacci points
      const rotY = t * 0.55;
      const rotX = Math.sin(t * 0.35) * 0.42 + 0.22;
      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX), sinX = Math.sin(rotX);

      const projected = basePts.map((p) => {
        const wave =
          1 +
          Math.sin(t * 2.2 + p.phase) * (st.state === "speaking" ? 0.068 : st.state === "recalling" ? 0.085 : 0.022);
        const x0 = p.x * wave;
        const y0 = p.y * wave;
        const z0 = p.z * wave;

        // Rotate Y
        const x1 = x0 * cosY - z0 * sinY;
        const z1 = x0 * sinY + z0 * cosY;
        // Rotate X
        const y2 = y0 * cosX - z1 * sinX;
        const z2 = y0 * sinX + z1 * cosX;

        const persp = 2.6 / (2.6 - z2 * 0.75);
        return {
          sx: cx + x1 * baseR * breath * persp,
          sy: cy + y2 * baseR * breath * persp,
          z: z2,
          persp,
          isMajor: p.isMajor,
        };
      });

      // 4. Inner translucent Fresnel glass orb
      const orbR = baseR * 0.72 * breath;
      const orb = ctx.createRadialGradient(cx - orbR * 0.28, cy - orbR * 0.28, 2, cx, cy, orbR);
      orb.addColorStop(0, "rgba(255,255,255,0.88)");
      orb.addColorStop(0.24, rgbStr(curC1, 0.52));
      orb.addColorStop(0.68, rgbStr(curC2, 0.22));
      orb.addColorStop(1, "rgba(3,5,11,0)");
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
      ctx.fill();

      // 5. Geodesic synaptic filaments between front-ish neighbors
      const maxDistSq = (size * 0.135) ** 2;
      ctx.lineWidth = 0.7;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        if (a.z < -0.25) continue;
        for (let j = i + 1; j < projected.length; j++) {
          const b = projected[j];
          if (b.z < -0.25) continue;
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const d2 = dx * dx + dy * dy;
          if (d2 < maxDistSq) {
            const depth = Math.max(0.05, ((a.z + b.z) * 0.5 + 1) * 0.5);
            const alpha = (1 - d2 / maxDistSq) * depth * (st.state === "recalling" ? 0.52 : 0.28);
            ctx.strokeStyle = rgbStr(i % 2 === 0 ? curC1 : curC2, alpha);
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
        }
      }

      // 6. Depth-sorted glowing synaptic nodes
      projected.sort((a, b) => a.z - b.z);
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        const depth = Math.max(0.12, (p.z + 1.15) / 2.15);
        const r = (p.isMajor ? 2.4 : 1.35) * p.persp * (size >= 180 ? 1 : 0.72);
        const col = p.isMajor ? curC2 : curC1;
        if (p.isMajor && depth > 0.5) {
          ctx.fillStyle = rgbStr(col, depth * 0.28);
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = p.isMajor && depth > 0.72 ? `rgba(255,255,255,${depth})` : rgbStr(col, depth * 0.92);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Concentric acoustic / listening / speaking resonance rings
      if (st.state === "listening" || st.state === "recalling" || st.state === "speaking") {
        const rings = st.state === "speaking" || st.state === "listening" ? 3 : 2;
        for (let k = 0; k < rings; k++) {
          const phase = (t * 0.65 + k / rings) % 1;
          const ringColor = st.state === "recalling" ? curC2 : k % 2 === 0 ? curC1 : curC2;
          const boost = 0.38 + smoothAmp * 0.45;
          ctx.strokeStyle = rgbStr(ringColor, (1 - phase) * boost);
          ctx.lineWidth = 1.1 + smoothAmp * 1.1;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR * (0.94 + phase * (0.58 + smoothAmp * 0.25)), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return (
    <div className="relative flex items-center justify-center select-none" style={{ width: size, height: size }}>
      <canvas ref={canvasRef} style={{ width: size, height: size }} />
    </div>
  );
}
