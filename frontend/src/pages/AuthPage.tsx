import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ccc } from "@ckb-ccc/connector-react";
import { Lock, Mail, User as UserIcon, ArrowRight, ArrowLeft } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { CKBTokenIcon, InfinityBrandMark } from "../components/BrandIcons";
import { TextInput } from "../components/ui/FormControls";
import { useToast } from "../components/ui/Toast";

export function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [walletBusy, setWalletBusy] = useState(false);
  const [pendingWalletStart, setPendingWalletStart] = useState(false);
  const { refresh } = useAuth();
  const { wallet, signerInfo, open } = ccc.useCcc();
  const toast = useToast();
  const navigate = useNavigate();

  const emailRef = useRef<HTMLInputElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);

  const finishWalletSignIn = async (addr: string) => {
    setWalletBusy(true);
    setPendingWalletStart(false);
    try {
      const res = await api.walletLogin({ wallet_address: addr });
      await refresh();
      if (res.is_new) {
        toast.success("Quick-started with your CKB Wallet! You can link an email anytime for multi-device access.");
      } else {
        toast.success("Signed in with your CKB Wallet.");
      }
      navigate("/dashboard");
    } catch (ex: any) {
      toast.error(ex.message || "Could not sign in with wallet");
    } finally {
      setWalletBusy(false);
    }
  };

  useEffect(() => {
    if (!pendingWalletStart || !signerInfo?.signer) return;
    let active = true;
    signerInfo.signer
      .getRecommendedAddress()
      .then((addr) => {
        if (active && addr) finishWalletSignIn(addr);
      })
      .catch(() => {
        if (active) setPendingWalletStart(false);
      });
    return () => {
      active = false;
    };
  }, [pendingWalletStart, signerInfo]);

  const handleWalletQuickStart = async () => {
    if (signerInfo?.signer) {
      try {
        const addr = await signerInfo.signer.getRecommendedAddress();
        if (addr) {
          await finishWalletSignIn(addr);
          return;
        }
      } catch {}
    }
    setPendingWalletStart(true);
    open();
  };

  useEffect(() => {
    // Focus directly on the active primary input when arriving or switching mode
    const timer = setTimeout(() => {
      if (mode === "register") nameRef.current?.focus();
      else emailRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [mode]);

  const validate = () => {
    const e: Record<string, string> = {};
    if (mode === "register" && !displayName.trim()) e.name = "Please enter your name";
    if (!email.trim() || !email.includes("@")) e.email = "Please enter a valid email address";
    if (password.length < 6) e.password = "Password must be at least 6 characters";
    setFieldErr(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === "login") {
        await api.login({ email, password });
        toast.success("Welcome back to Infinity Memories.");
      } else {
        await api.register({ email, display_name: displayName, password });
        toast.success("Your account has been created!");
      }
      await refresh();
      navigate("/dashboard");
    } catch (ex: any) {
      toast.error(ex.message || "Something went wrong, please try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex-1 min-h-[100dvh] flex items-center justify-center px-4 pt-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:py-10 overflow-hidden">
      {/* Subtle sanctuary ambiance blended with global AmbientBackdrop */}
      <img
        src="/art/sanctuary-chamber.jpg"
        alt=""
        className="absolute inset-0 w-full h-full object-cover opacity-25 mix-blend-lighten pointer-events-none select-none"
      />
      {/* Focused radial halo centering attention directly on the login card */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[620px] rounded-full blur-[130px] pointer-events-none"
        style={{
          background:
            "radial-gradient(circle, rgba(56,189,248,0.22) 0%, rgba(99,102,241,0.14) 45%, transparent 72%)",
        }}
      />

      {/* Minimal top-left back button so screen stays distraction-free */}
      <Link
        to="/"
        className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 sm:top-6 sm:left-6 z-20 h-9 inline-flex items-center gap-2 px-3.5 sm:px-4 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-medium text-slate-200 backdrop-blur-xl transition"
      >
        <ArrowLeft className="w-3.5 h-3.5 text-sky-300" />
        <span>Back to Home</span>
      </Link>

      {/* Center-focused Login Card */}
      <div className="relative z-10 w-full max-w-[430px] animate-fade-up">
        <div className="surface-elevated rounded-[28px] sm:rounded-[32px] p-6 sm:p-9 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.92),0_0_60px_-15px_rgba(56,189,248,0.26)]">
          <div className="flex flex-col items-center text-center mb-6">
            <InfinityBrandMark className="w-12 h-12 mb-3" />
            <h1 className="font-display text-2xl font-bold text-white leading-tight">
              {mode === "login" ? "Welcome back" : "Create your space"}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              {mode === "login"
                ? "Sign in to your memories & expert studio"
                : "Start free — preserve stories or launch an expert"}
            </p>
          </div>

          {/* 1-Click Quick Start with CKB Wallet */}
          <div className="space-y-2 mb-5">
            <button
              type="button"
              disabled={walletBusy || busy}
              onClick={handleWalletQuickStart}
              className="w-full h-11 rounded-2xl bg-sky-500/[0.12] hover:bg-sky-500/[0.2] border border-sky-400/35 text-sky-100 text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition disabled:opacity-50"
            >
              <CKBTokenIcon className="w-4 h-4 shrink-0" />
              <span>
                {walletBusy
                  ? "Starting with CKB Wallet..."
                  : wallet
                  ? "Continue with Connected CKB Wallet"
                  : "Quick Start with CKB Wallet"}
              </span>
            </button>
            <p className="text-[11px] text-center text-slate-400">
              Instant access via JoyID or MetaMask — link an email later to manage across devices.
            </p>
          </div>

          <div className="relative flex items-center justify-center mb-5">
            <div className="absolute inset-x-0 h-px bg-white/[0.08]" />
            <span className="relative px-3 bg-[#090E1C] text-[11px] text-slate-500">or continue with email</span>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-black/50 border border-white/[0.08] text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setFieldErr({});
              }}
              className={`h-9 rounded-xl font-semibold transition ${
                mode === "login" ? "bg-white/[0.12] text-white shadow-sm" : "text-slate-400 hover:text-white"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setFieldErr({});
              }}
              className={`h-9 rounded-xl font-semibold transition ${
                mode === "register" ? "bg-white/[0.12] text-white shadow-sm" : "text-slate-400 hover:text-white"
              }`}
            >
              Create account
            </button>
          </div>

          <form noValidate onSubmit={submit} className="space-y-4 mt-6">
            {mode === "register" && (
              <TextInput
                ref={nameRef}
                label="Your name"
                name="display_name"
                icon={<UserIcon className="w-4 h-4" />}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setFieldErr((p) => ({ ...p, name: "" }));
                }}
                error={fieldErr.name}
                placeholder="e.g. Elena Parker"
              />
            )}

            <TextInput
              ref={emailRef}
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              icon={<Mail className="w-4 h-4" />}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFieldErr((p) => ({ ...p, email: "" }));
              }}
              error={fieldErr.email}
              placeholder="you@domain.com"
            />

            <TextInput
              label="Password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              icon={<Lock className="w-4 h-4" />}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFieldErr((p) => ({ ...p, password: "" }));
              }}
              error={fieldErr.password}
              placeholder="Enter password..."
            />

            <button
              disabled={busy}
              className="w-full h-11 rounded-2xl font-semibold text-sm text-white btn-luminous inline-flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
            >
              <span>{busy ? "Signing in..." : mode === "login" ? "Sign in" : "Create account"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
