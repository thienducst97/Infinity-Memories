import React, { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  kind: ToastKind;
  title?: string;
  message: string;
  duration: number;
}

interface ToastAPI {
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
}

const ToastContext = createContext<ToastAPI>({
  success: () => {},
  error: () => {},
  info: () => {},
});

let seq = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string, title?: string, duration = 4500) => {
      const id = seq++;
      setItems((prev) => [...prev.slice(-4), { id, kind, title, message, duration }]);
      window.setTimeout(() => remove(id), duration);
    },
    [remove]
  );

  const api: ToastAPI = {
    success: (m, t) => push("success", m, t),
    error: (m, t) => push("error", m, t, 6000),
    info: (m, t) => push("info", m, t),
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* Floating Top-Right Notification Stack */}
      <div className="fixed top-20 right-4 sm:right-6 z-[90] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none">
        {items.map((t) => {
          const styles =
            t.kind === "success"
              ? {
                  border: "border-emerald-400/35",
                  bar: "from-emerald-400 to-sky-400",
                  icon: <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />,
                  bg: "bg-[#061314]/92",
                }
              : t.kind === "error"
              ? {
                  border: "border-rose-400/40",
                  bar: "from-rose-400 to-amber-400",
                  icon: <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />,
                  bg: "bg-[#15080D]/94",
                }
              : {
                  border: "border-sky-400/35",
                  bar: "from-sky-400 to-indigo-400",
                  icon: <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />,
                  bg: "bg-[#07101F]/94",
                };

          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto relative overflow-hidden rounded-2xl border ${styles.border} ${styles.bg} backdrop-blur-2xl shadow-2xl shadow-black/70 px-4 py-3.5 animate-fade-up`}
            >
              <div className="flex items-start gap-3">
                {styles.icon}
                <div className="flex-1 min-w-0">
                  {t.title && <div className="text-xs font-semibold text-white mb-0.5">{t.title}</div>}
                  <div className="text-xs text-slate-200 leading-relaxed">{t.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => remove(t.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div
                className={`absolute bottom-0 left-0 h-[2px] bg-gradient-to-r ${styles.bar} opacity-80`}
                style={{
                  width: "100%",
                  animation: `toastShrink ${t.duration}ms linear forwards`,
                }}
              />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
