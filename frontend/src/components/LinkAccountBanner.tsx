import { useState } from "react";
import { createPortal } from "react-dom";
import { Mail, Lock, User as UserIcon, ArrowRight, X } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { AdminVaultShieldIcon, CKBTokenIcon, WalletVaultIcon } from "./BrandIcons";
import { TextInput } from "./ui/FormControls";
import { useToast } from "./ui/Toast";

export function LinkAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(
    user?.display_name && !user.display_name.startsWith("Explorer ") ? user.display_name : ""
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (!open || !user) return null;

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!email.trim() || !email.includes("@")) e.email = "Please enter a valid email address";
    if (password.length < 6) e.password = "Password must be at least 6 characters";
    setErr(e);
    if (Object.keys(e).length > 0) return;

    setBusy(true);
    try {
      await api.linkAccount({
        email: email.trim(),
        display_name: displayName.trim() || email.trim().split("@")[0],
        password,
      });
      await refresh();
      toast.success("Email account linked! You can now sign in with either email or your CKB wallet.");
      onClose();
    } catch (ex: any) {
      toast.error(ex.message || "Could not link email account");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-up"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full sm:max-w-[460px] max-h-[92dvh] overflow-y-auto surface-elevated rounded-t-[28px] sm:rounded-[32px] p-5 sm:p-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-7 border border-white/[0.15] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)] space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-white/20 mx-auto -mt-1" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
              <AdminVaultShieldIcon className="w-4 h-4" /> Account Recovery &amp; Sync
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-0.5">Link Email &amp; Password</h2>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Manage your profiles from any device without needing your wallet connected every time.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.1] text-slate-400 hover:text-white transition shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user.wallet_address && (
          <div className="p-3 rounded-2xl bg-[#040712]/80 border border-emerald-400/25 flex items-center gap-2.5 text-xs">
            <CKBTokenIcon className="w-4 h-4 shrink-0" />
            <span className="text-slate-400 shrink-0">Keeping wallet:</span>
            <span className="font-mono text-emerald-300 truncate">
              {user.wallet_address.slice(0, 10)}…{user.wallet_address.slice(-8)}
            </span>
          </div>
        )}

        <form noValidate onSubmit={submit} className="space-y-3.5">
          <TextInput
            label="Your name"
            icon={<UserIcon className="w-4 h-4" />}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Elena Parker"
          />
          <TextInput
            label="Email address"
            type="email"
            autoComplete="email"
            icon={<Mail className="w-4 h-4" />}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErr((p) => ({ ...p, email: "" }));
            }}
            error={err.email}
            placeholder="you@domain.com"
          />
          <TextInput
            label="Create password"
            type="password"
            autoComplete="new-password"
            icon={<Lock className="w-4 h-4" />}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setErr((p) => ({ ...p, password: "" }));
            }}
            error={err.password}
            placeholder="At least 6 characters"
          />

          <button
            disabled={busy}
            className="w-full h-11 rounded-2xl btn-luminous text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 mt-1"
          >
            <span>{busy ? "Linking account..." : "Save & Link Account"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>,
    document.body
  );
}

export function LinkAccountBanner() {
  const { user } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem("im_link_banner_dismissed") === "1";
    } catch {
      return false;
    }
  });

  if (!user?.is_wallet_only || dismissed) return null;

  return (
    <>
      <div className="surface-panel rounded-[22px] sm:rounded-[26px] p-3.5 sm:p-5 border border-sky-400/25 bg-sky-500/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
            <WalletVaultIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">
              Quick-started with your CKB Wallet
            </div>
            <p className="text-[11px] text-slate-300/90 mt-0.5 leading-relaxed">
              Link an email &amp; password to manage your profiles across devices — your wallet and memories stay linked.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="flex-1 sm:flex-initial h-9 px-4 rounded-full btn-luminous text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Mail className="w-3.5 h-3.5" /> Link Email Account
          </button>
          <button
            type="button"
            onClick={() => {
              setDismissed(true);
              try {
                sessionStorage.setItem("im_link_banner_dismissed", "1");
              } catch {}
            }}
            className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-400 hover:text-white transition shrink-0"
            aria-label="Dismiss suggestion"
            title="Dismiss for now"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <LinkAccountModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
