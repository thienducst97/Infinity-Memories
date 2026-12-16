import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AlertTriangle, Sparkles, X } from "lucide-react";

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ opts: ConfirmOptions; resolve: (v: boolean) => void } | null>(null);

  const ask = useCallback<ConfirmFn>((opts) => {
    return new Promise<boolean>((resolve) => {
      setState({ opts, resolve });
    });
  }, []);

  const close = useCallback(
    (result: boolean) => {
      if (state) {
        state.resolve(result);
        setState(null);
      }
    },
    [state]
  );

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, close]);

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {state && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-md animate-fade-up"
          onClick={() => close(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="surface-elevated rounded-t-[28px] sm:rounded-[28px] p-6 sm:p-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-7 w-full sm:max-w-md border border-white/[0.14] shadow-2xl space-y-5"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-white/20 mx-auto -mt-2" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
                    state.opts.danger
                      ? "bg-rose-500/15 border-rose-400/30 text-rose-300"
                      : "bg-sky-500/15 border-sky-400/30 text-sky-300"
                  }`}
                >
                  {state.opts.danger ? <AlertTriangle className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />}
                </div>
                <h3 className="font-display text-lg font-bold text-white leading-snug">{state.opts.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => close(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">{state.opts.description}</p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => close(false)}
                className="px-4 py-2.5 rounded-full text-xs font-medium bg-white/[0.05] border border-white/[0.1] text-slate-300 hover:text-white hover:bg-white/[0.1] transition"
              >
                {state.opts.cancelText || "Cancel"}
              </button>
              <button
                type="button"
                onClick={() => close(true)}
                className={`px-5 py-2.5 rounded-full text-xs font-semibold transition ${
                  state.opts.danger
                    ? "bg-gradient-to-r from-rose-500 to-orange-500 text-white hover:brightness-110 shadow-lg shadow-rose-950/50"
                    : "btn-luminous text-white"
                }`}
              >
                {state.opts.confirmText || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}
