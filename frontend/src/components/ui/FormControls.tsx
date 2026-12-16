import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Eye, EyeOff, AlertCircle } from "lucide-react";

/* ============================================================================
 * TextInput — Custom obsidian input with icon slot, password toggle & inline error
 * ============================================================================ */
interface TextInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  error?: string;
  hint?: string;
  icon?: React.ReactNode;
  mono?: boolean;
  compact?: boolean;
}

export const TextInput = React.forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  {
    label,
    error,
    hint,
    icon,
    mono,
    compact,
    type = "text",
    className = "",
    id,
    ...rest
  },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  const [showPw, setShowPw] = useState(false);
  const isPassword = type === "password";
  const resolvedType = isPassword ? (showPw ? "text" : "password") : type;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-slate-300 mb-1.5">
          {label}
        </label>
      )}
      <div className="relative group">
        {icon && (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-sky-300 transition-colors">
            {icon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          type={resolvedType}
          className={`w-full rounded-2xl surface-input text-white placeholder:text-slate-500 ${
            compact ? "h-10 sm:h-9 text-base sm:text-xs" : "h-11 text-base sm:text-sm"
          } ${icon ? "pl-10" : "px-4"} ${isPassword ? "pr-11" : "pr-4"} ${
            mono ? "font-mono" : ""
          } ${error ? "!border-rose-400/60 !shadow-[0_0_0_3px_rgba(251,113,133,0.14)]" : ""} ${className}`}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPw((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] transition"
            aria-label={showPw ? "Hide password" : "Show password"}
          >
            {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
      </div>
      {error ? (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-rose-300 animate-fade-up">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : hint ? (
        <div className="mt-1 text-[11px] text-slate-500">{hint}</div>
      ) : null}
    </div>
  );
});

/* ============================================================================
 * TextArea — Custom obsidian multiline input with inline error & char counter
 * ============================================================================ */
interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
  showCount?: boolean;
}

export function TextArea({
  label,
  error,
  hint,
  showCount,
  className = "",
  id,
  value,
  ...rest
}: TextAreaProps) {
  const autoId = useId();
  const inputId = id || autoId;
  const count = typeof value === "string" ? value.length : 0;

  return (
    <div className="w-full">
      {(label || showCount) && (
        <div className="flex items-center justify-between mb-1.5">
          {label ? (
            <label htmlFor={inputId} className="block text-xs font-medium text-slate-300">
              {label}
            </label>
          ) : (
            <span />
          )}
          {showCount && <span className="text-[11px] font-mono text-slate-500">{count} chars</span>}
        </div>
      )}
      <textarea
        id={inputId}
        value={value}
        className={`w-full px-4 py-3 rounded-2xl surface-input text-base sm:text-sm text-white placeholder:text-slate-500 leading-relaxed resize-y ${
          error ? "!border-rose-400/60 !shadow-[0_0_0_3px_rgba(251,113,133,0.14)]" : ""
        } ${className}`}
        {...rest}
      />
      {error ? (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-rose-300 animate-fade-up">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : hint ? (
        <div className="mt-1 text-[11px] text-slate-500">{hint}</div>
      ) : null}
    </div>
  );
}

/* ============================================================================
 * CustomSelect — Full bespoke glass dropdown replacing native HTML <select>
 * ============================================================================ */
export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  dotColor?: string;
}

interface CustomSelectProps<T extends string = string> {
  label?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  compact?: boolean;
  className?: string;
  align?: "left" | "right";
}

export function CustomSelect<T extends string = string>({
  label,
  value,
  options,
  onChange,
  placeholder = "Select an option...",
  compact = false,
  className = "",
  align = "left",
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const selected = options.find((o) => o.value === value);

  const updatePosition = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const estHeight = Math.min(280, options.length * 42 + 16);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;

    const style: React.CSSProperties = {
      position: "fixed",
      minWidth: Math.max(rect.width, 160),
      maxWidth: 300,
      maxHeight: Math.min(280, Math.max(140, openUp ? spaceAbove - 8 : spaceBelow - 8)),
      overflowY: "auto",
      zIndex: 95,
    };

    if (openUp) {
      style.bottom = window.innerHeight - rect.top + 8;
    } else {
      style.top = rect.bottom + 8;
    }

    if (align === "right") {
      style.right = Math.max(12, window.innerWidth - rect.right);
    } else {
      style.left = Math.max(12, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 180) - 12));
    }

    setMenuStyle(style);
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onReposition = () => updatePosition();
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [open, options.length, align]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {label && <div className="block text-xs font-medium text-slate-300 mb-1.5">{label}</div>}
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 rounded-2xl surface-input text-left transition ${
          compact ? "h-10 sm:h-9 px-3 text-sm sm:text-xs" : "h-11 px-4 text-sm"
        } ${open ? "!border-sky-400/55 !shadow-[0_0_0_3px_rgba(56,189,248,0.12)]" : ""}`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selected?.dotColor && (
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className={selected ? "text-white truncate" : "text-slate-500 truncate"}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${open ? "rotate-180 text-sky-300" : ""}`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={menuStyle}
            className="w-max rounded-2xl border border-white/[0.14] bg-[#080E1D]/95 backdrop-blur-2xl shadow-2xl shadow-black/80 p-1.5 space-y-0.5 animate-fade-up"
          >
            {options.map((opt) => {
              const isSel = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSel}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-start justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition ${
                    isSel
                      ? "bg-sky-500/15 text-white border border-sky-400/25"
                      : "text-slate-300 hover:bg-white/[0.06] hover:text-white border border-transparent"
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {opt.dotColor && (
                      <span
                        className="w-2.5 h-2.5 rounded-full mt-1 shrink-0"
                        style={{ backgroundColor: opt.dotColor }}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{opt.label}</div>
                      {opt.description && <div className="text-[11px] text-slate-400 mt-0.5">{opt.description}</div>}
                    </div>
                  </div>
                  {isSel && <Check className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

/* ============================================================================
 * SwitchToggle — Custom animated luminous toggle replacing native checkbox
 * ============================================================================ */
export function SwitchToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-3 py-1.5 text-left group"
    >
      <div className="min-w-0">
        <div className="text-xs text-slate-200 group-hover:text-white transition">{label}</div>
        {description && <div className="text-[11px] text-slate-500">{description}</div>}
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-all duration-200 ${
          checked
            ? "bg-gradient-to-r from-sky-400 to-indigo-500 border-sky-300/60 shadow-[0_0_16px_rgba(56,189,248,0.4)]"
            : "bg-slate-900 border-white/15"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
            checked ? "translate-x-5" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
}

/* ============================================================================
 * CustomSlider — Custom pointer-draggable luminous range slider (no <input type="range">)
 * ============================================================================ */
export function CustomSlider({
  label,
  value,
  min = 1,
  max = 10,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const clamped = Math.max(min, Math.min(max, value ?? min));
  const pct = ((clamped - min) / Math.max(1, max - min)) * 100;

  const updateFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const next = Math.round(min + ratio * (max - min));
    if (next !== clamped) onChange(next);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (dragging.current) updateFromClientX(e.clientX);
    };
    const onUp = () => {
      dragging.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  });

  return (
    <div className="p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] select-none">
      <div className="flex items-center justify-between text-xs mb-3">
        <span className="text-slate-300">{label}</span>
        <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200 font-mono text-[11px]">
          {suffix ? `${clamped}${suffix}` : `${clamped}/${max}`}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(max, clamped + 1));
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(min, clamped - 1));
        }}
        onPointerDown={(e) => {
          dragging.current = true;
          updateFromClientX(e.clientX);
        }}
        className="relative h-8 sm:h-6 flex items-center cursor-pointer focus:outline-none touch-none"
      >
        <div className="w-full h-1.5 rounded-full bg-slate-800/90 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-400 via-indigo-400 to-amber-300 transition-[width] duration-75"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 sm:w-4 sm:h-4 rounded-full bg-white border-2 border-sky-400 shadow-[0_0_14px_rgba(56,189,248,0.8)] transition-[left] duration-75"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}
