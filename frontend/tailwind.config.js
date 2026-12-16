/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', '"Be Vietnam Pro"', "system-ui", "sans-serif"],
        sans: ['"Be Vietnam Pro"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      colors: {
        obsidian: "#03050B",
        abyss: "#070B16",
        synapse: "#38BDF8",
        neural: "#A78BFA",
        ambermem: "#F59E0B",
      },
      animation: {
        "fade-up": "fadeUp 0.65s cubic-bezier(0.16, 1, 0.3, 1) both",
        "float-slow": "floatSlow 11s ease-in-out infinite",
        "shimmer-slow": "shimmerSlow 3.6s linear infinite",
        "pulse-ring": "pulseRing 2.6s cubic-bezier(0.24, 0, 0.38, 1) infinite",
      },
      keyframes: {
        fadeUp: {
          "0%": { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        floatSlow: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-5px)" },
        },
        shimmerSlow: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        pulseRing: {
          "0%": { transform: "scale(0.92)", opacity: "0.7" },
          "100%": { transform: "scale(1.45)", opacity: "0" },
        },
      },
    },
  },
  plugins: [],
};
