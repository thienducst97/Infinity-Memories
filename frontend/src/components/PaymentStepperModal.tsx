import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ccc } from "@ckb-ccc/connector-react";
import {
  X,
  Check,
  CheckCircle2,
  Wallet,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  Clock,
  ShieldCheck,
  AlertTriangle,
  KeyRound,
} from "lucide-react";
import { formatBaseUnits } from "../lib/api";
import {
  getWalletSUSDBalance,
  sendCKBPayment,
  sendSUSDPayment,
  sendSplitCKBPayment,
  sendSplitSUSDPayment,
} from "../lib/ckb";
import { CKBTokenIcon, SUSDTokenIcon } from "./BrandIcons";
import { TextInput } from "./ui/FormControls";
import { useToast } from "./ui/Toast";

export interface SplitBreakdown {
  creatorPct: number;
  platformPct: number;
  creatorShareBase: number;
  platformFeeBase: number;
  splitMode: "onchain_split" | "platform_ledger";
  creatorWallet?: string;
}

export interface CheckoutOrder {
  id: string;
  asset: "CKB" | "SUSD";
  amountBase: number;
  treasuryAddress: string;
  status: string; // pending | confirming | confirmed | failed | expired
  txHash?: string;
  txStatus?: string;
  errorMessage?: string;
  expiresAt?: string;
  confirmedAt?: string;
  split?: SplitBreakdown;
}

export interface PaymentStepperModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  badgeText?: string;
  durationLabel: string;
  priceSUSD: number; // base units (8 decimals)
  priceCKB: number;  // shannons (8 decimals)
  initialAsset?: "SUSD" | "CKB";
  /** Optional preview split info shown on Step 1 before order is created */
  previewSplit?: {
    creatorPct: number;
    platformPct: number;
    supportsAtomicSUSD: boolean;
    supportsAtomicCKB: boolean;
  };
  /** Optional existing order to resume (automatically opens at Step 2 or Step 3) */
  resumeOrder?: CheckoutOrder | null;
  explorerTxPrefix?: string;
  ckbFaucetUrl?: string;
  susdFaucetUrl?: string;
  successCtaLabel?: string;
  onSuccessCta?: () => void;
  onCreateOrder: (asset: "SUSD" | "CKB", senderAddress: string) => Promise<CheckoutOrder>;
  onVerifyOrder: (
    orderId: string,
    txHash: string,
    senderAddress: string
  ) => Promise<{ order: CheckoutOrder; verified: boolean; message?: string }>;
}

const STEPS = [
  { num: 1, label: "Review" },
  { num: 2, label: "Pay" },
  { num: 3, label: "Confirm" },
  { num: 4, label: "Active" },
] as const;

export function PaymentStepperModal({
  open,
  onClose,
  title,
  subtitle,
  badgeText,
  durationLabel,
  priceSUSD,
  priceCKB,
  initialAsset = "SUSD",
  previewSplit,
  resumeOrder,
  explorerTxPrefix = "https://testnet.explorer.nervos.org/transaction/",
  ckbFaucetUrl = "https://faucet.nervos.org/",
  susdFaucetUrl = "https://susd.truthixify.dev/",
  successCtaLabel = "Done",
  onSuccessCta,
  onCreateOrder,
  onVerifyOrder,
}: PaymentStepperModalProps) {
  const toast = useToast();
  const { wallet, open: openWallet, signerInfo } = ccc.useCcc();
  const signer = signerInfo?.signer;

  const defaultAsset: "SUSD" | "CKB" =
    initialAsset === "SUSD" && priceSUSD > 0 ? "SUSD" : priceCKB > 0 ? "CKB" : "SUSD";

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [asset, setAsset] = useState<"SUSD" | "CKB">(defaultAsset);
  const [payMethod, setPayMethod] = useState<"wallet" | "manual">("wallet");
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [manualTx, setManualTx] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const [walletAddr, setWalletAddr] = useState("");
  const [ckbBal, setCkbBal] = useState<bigint>(0n);
  const [susdBal, setSusdBal] = useState<bigint>(0n);
  const [balLoaded, setBalLoaded] = useState(false);
  const [loadingBal, setLoadingBal] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [confirmStartedAt, setConfirmStartedAt] = useState<number>(0);

  // Sync state whenever modal opens or resumeOrder changes
  useEffect(() => {
    if (!open) return;
    setErrorMsg("");
    setStatusMsg("");
    setPayMethod("wallet");
    if (resumeOrder) {
      setOrder(resumeOrder);
      setAsset(resumeOrder.asset);
      setManualTx(resumeOrder.txHash || "");
      if (resumeOrder.status === "confirmed") setStep(4);
      else if (resumeOrder.txHash && resumeOrder.status === "confirming") {
        setConfirmStartedAt(Date.now());
        setStep(3);
      } else {
        setStep(2);
      }
    } else {
      setOrder(null);
      setManualTx("");
      setAsset(defaultAsset);
      setStep(1);
    }
  }, [open, resumeOrder?.id]);

  // Fetch wallet address & balances when modal is open — batch state updates to prevent jitter
  const fetchBalances = async () => {
    if (!signer) {
      setWalletAddr("");
      setCkbBal(0n);
      setSusdBal(0n);
      setBalLoaded(false);
      setLoadingBal(false);
      return;
    }
    setLoadingBal(true);
    try {
      const addr = await signer.getRecommendedAddress();
      const [c, s] = await Promise.all([
        signer.getBalance().catch(() => 0n),
        getWalletSUSDBalance(signer).catch(() => 0n),
      ]);
      setWalletAddr(addr);
      setCkbBal(c);
      setSusdBal(s);
      setBalLoaded(true);
    } catch {
      // ignore transient RPC errors
    } finally {
      setLoadingBal(false);
    }
  };

  useEffect(() => {
    if (open) fetchBalances();
  }, [open, signer]);

  // Live 1s clock for countdown timer & elapsed confirmation counter
  useEffect(() => {
    if (!open || (step !== 2 && step !== 3)) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, step]);

  // Auto-poll verification every 4 seconds on Step 3
  useEffect(() => {
    if (!open || step !== 3 || !order?.txHash || order.status === "confirmed") return;
    let cancelled = false;
    const poll = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await onVerifyOrder(order.id, order.txHash!, walletAddr);
        if (cancelled) return;
        setOrder(res.order);
        if (res.verified || res.order.status === "confirmed") {
          clearInterval(poll);
          setStep(4);
          fetchBalances();
        } else if (res.order.status === "failed") {
          clearInterval(poll);
          setErrorMsg(res.order.errorMessage || "Transaction did not match expected outputs.");
        } else if (res.message) {
          setStatusMsg(res.message);
        }
      } catch {
        // retry on next interval
      }
    }, 4000);

    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [open, step, order?.id, order?.txHash, order?.status, walletAddr]);

  // Close on Escape unless mid-transaction signing
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const activeAmountBase = order ? order.amountBase : asset === "SUSD" ? priceSUSD : priceCKB;

  const balanceCheck = useMemo(() => {
    // Never flash "Insufficient balance" before RPC balances have finished loading
    if (!wallet || !walletAddr || !balLoaded) return { connected: Boolean(wallet), ok: true, warning: "" };
    const need = BigInt(activeAmountBase || 0);
    if (asset === "SUSD") {
      if (susdBal < need) {
        return {
          connected: true,
          ok: false,
          warning: `Insufficient SUSD balance (${(Number(susdBal) / 1e8).toFixed(2)} SUSD). Need ${formatBaseUnits(activeAmountBase)} SUSD.`,
        };
      }
      const needCap = order?.split?.splitMode === "onchain_split" ? 300_00000000n : 150_00000000n;
      if (ckbBal < needCap) {
        return {
          connected: true,
          ok: false,
          warning: `Sending SUSD requires ~${Number(needCap / 100000000n)} CKB for xUDT cell capacity (you have ${(Number(ckbBal) / 1e8).toFixed(1)} CKB).`,
        };
      }
      return { connected: true, ok: true, warning: "" };
    }
    if (ckbBal < need + 62_00000000n) {
      return {
        connected: true,
        ok: false,
        warning: `Insufficient CKB balance (${(Number(ckbBal) / 1e8).toFixed(2)} CKB). Need ${formatBaseUnits(activeAmountBase)} CKB + change.`,
      };
    }
    return { connected: true, ok: true, warning: "" };
  }, [wallet, walletAddr, asset, activeAmountBase, susdBal, ckbBal, order?.split?.splitMode]);

  const countdownLabel = useMemo(() => {
    if (!order?.expiresAt) return "";
    const diff = Math.max(0, Math.floor((new Date(order.expiresAt).getTime() - nowMs) / 1000));
    const m = Math.floor(diff / 60);
    const s = diff % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }, [order?.expiresAt, nowMs]);

  const elapsedSec = confirmStartedAt ? Math.max(0, Math.floor((nowMs - confirmStartedAt) / 1000)) : 0;

  if (!open) return null;

  const handleContinueFromStep1 = async () => {
    setErrorMsg("");
    setBusy(true);
    try {
      const created = await onCreateOrder(asset, walletAddr);
      setOrder(created);
      setManualTx(created.txHash || "");
      setStep(2);
    } catch (ex: any) {
      setErrorMsg(ex.message || "Could not create payment order.");
    } finally {
      setBusy(false);
    }
  };

  const handleDirectWalletPay = async () => {
    if (!order) return;
    if (!signer || !wallet) {
      openWallet();
      return;
    }
    if (!balanceCheck.ok) {
      setErrorMsg(balanceCheck.warning);
      return;
    }
    setErrorMsg("");
    setBusy(true);
    setStatusMsg("Waiting for signature approval in your CKB wallet...");
    try {
      let txHash = "";
      const split = order.split;
      if (split && split.splitMode === "onchain_split" && split.creatorWallet) {
        if (order.asset === "SUSD") {
          txHash = await sendSplitSUSDPayment(signer, [
            { address: split.creatorWallet, amountBase: BigInt(split.creatorShareBase) },
            { address: order.treasuryAddress, amountBase: BigInt(split.platformFeeBase) },
          ]);
        } else {
          txHash = await sendSplitCKBPayment(signer, [
            { address: split.creatorWallet, shannons: BigInt(split.creatorShareBase) },
            { address: order.treasuryAddress, shannons: BigInt(split.platformFeeBase) },
          ]);
        }
      } else {
        if (order.asset === "SUSD") {
          txHash = await sendSUSDPayment(signer, order.treasuryAddress, BigInt(order.amountBase));
        } else {
          txHash = await sendCKBPayment(signer, order.treasuryAddress, BigInt(order.amountBase));
        }
      }

      setManualTx(txHash);
      setOrder((prev) => (prev ? { ...prev, txHash, status: "confirming" } : prev));
      setConfirmStartedAt(Date.now());
      setStatusMsg("Broadcast to CKB Testnet. Waiting for block confirmation...");
      setStep(3);

      const res = await onVerifyOrder(order.id, txHash, walletAddr);
      setOrder(res.order);
      if (res.verified || res.order.status === "confirmed") {
        setStep(4);
        fetchBalances();
      } else if (res.order.status === "failed") {
        setErrorMsg(res.order.errorMessage || "Verification failed.");
      } else if (res.message) {
        setStatusMsg(res.message);
      }
    } catch (ex: any) {
      setErrorMsg(ex.message || "Wallet signing cancelled or failed. You can retry anytime.");
      setStatusMsg("");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitManualTx = async () => {
    if (!order) return;
    const hash = manualTx.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
      setErrorMsg("Enter a valid CKB transaction hash (0x followed by 64 hex characters).");
      return;
    }
    setErrorMsg("");
    setBusy(true);
    try {
      setConfirmStartedAt(Date.now());
      setOrder((prev) => (prev ? { ...prev, txHash: hash, status: "confirming" } : prev));
      setStep(3);
      const res = await onVerifyOrder(order.id, hash, walletAddr);
      setOrder(res.order);
      if (res.verified || res.order.status === "confirmed") {
        setStep(4);
      } else if (res.order.status === "failed") {
        setErrorMsg(res.order.errorMessage || "Transaction did not match order requirements.");
      } else {
        setStatusMsg(res.message || "Transaction detected. Waiting for CKB block commitment...");
      }
    } catch (ex: any) {
      setErrorMsg(ex.message || "Could not verify transaction hash.");
    } finally {
      setBusy(false);
    }
  };

  const handleManualCheckNow = async () => {
    if (!order?.txHash) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const res = await onVerifyOrder(order.id, order.txHash, walletAddr);
      setOrder(res.order);
      if (res.verified || res.order.status === "confirmed") {
        setStep(4);
      } else if (res.order.status === "failed") {
        setErrorMsg(res.order.errorMessage || "Verification failed.");
      } else {
        setStatusMsg(res.message || "Still propagating on CKB Testnet — checking again automatically...");
      }
    } catch (ex: any) {
      setErrorMsg(ex.message || "RPC check failed.");
    } finally {
      setBusy(false);
    }
  };

  const copyText = (val: string, label: string) => {
    navigator.clipboard.writeText(val);
    toast.success(`Copied ${label}!`);
  };

  const previewCreatorBase = previewSplit
    ? activeAmountBase - Math.floor((activeAmountBase * previewSplit.platformPct) / 100)
    : 0;
  const previewPlatformBase = previewSplit ? activeAmountBase - previewCreatorBase : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-up"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full sm:max-w-[540px] max-h-[92dvh] overflow-y-auto surface-elevated rounded-t-[28px] sm:rounded-[32px] p-5 sm:p-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-7 border border-white/[0.15] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.95)] space-y-5 sm:space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-white/20 mx-auto -mt-1" />
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            {badgeText && (
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                <ShieldCheck className="w-3.5 h-3.5" /> {badgeText}
              </div>
            )}
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-0.5">{title}</h2>
            <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-slate-400 hover:text-white transition shrink-0 disabled:opacity-40"
            aria-label="Close checkout"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4-Step Production Progress Stepper */}
        <div className="relative flex items-center justify-between px-1">
          <div className="absolute left-6 right-6 top-4 h-[2px] bg-white/[0.08] z-0" />
          <div
            className="absolute left-6 top-4 h-[2px] bg-gradient-to-r from-sky-400 via-indigo-400 to-emerald-400 transition-all duration-300 z-0"
            style={{ width: `calc(${((step - 1) / 3) * 100}% - ${step === 1 ? "0px" : "24px"})` }}
          />
          {STEPS.map((s) => {
            const done = step > s.num || (step === 4 && s.num === 4);
            const current = step === s.num && step !== 4;
            return (
              <div key={s.num} className="relative z-10 flex flex-col items-center gap-1.5">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border transition-all ${
                    done
                      ? "bg-emerald-500 text-slate-950 border-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.45)]"
                      : current
                      ? "bg-[#0B192E] text-sky-200 border-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.45)]"
                      : "bg-[#070B17] text-slate-500 border-white/[0.12]"
                  }`}
                >
                  {done ? <Check className="w-4 h-4" /> : s.num}
                </div>
                <span className={`text-[11px] font-medium ${done || current ? "text-white" : "text-slate-500"}`}>
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Inline Error Alert */}
        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-400/35 text-xs text-rose-200 flex items-start gap-2.5 animate-fade-up">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <div className="leading-relaxed">{errorMsg}</div>
          </div>
        )}

        {/* =================================================================
            STEP 1: REVIEW ORDER & CHOOSE CURRENCY
           ================================================================= */}
        {step === 1 && (
          <div className="space-y-5 animate-fade-up">
            {/* Currency Selection */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">1. Choose payment asset (CKB Testnet)</div>
              <div className="grid grid-cols-2 gap-3">
                {priceSUSD > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAsset("SUSD");
                      setErrorMsg("");
                    }}
                    className={`p-4 rounded-2xl border text-left transition flex items-center gap-3 ${
                      asset === "SUSD"
                        ? "bg-amber-400/15 border-amber-400/45 shadow-[0_0_24px_-8px_rgba(245,158,11,0.4)]"
                        : "bg-white/[0.03] border-white/[0.09] hover:bg-white/[0.07]"
                    }`}
                  >
                    <SUSDTokenIcon className="w-8 h-8 shrink-0" />
                    <div>
                      <div className="font-mono text-base font-bold text-white">{formatBaseUnits(priceSUSD)} SUSD</div>
                      <div className="text-[11px] text-slate-400">{durationLabel}</div>
                    </div>
                  </button>
                )}
                {priceCKB > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAsset("CKB");
                      setErrorMsg("");
                    }}
                    className={`p-4 rounded-2xl border text-left transition flex items-center gap-3 ${
                      asset === "CKB"
                        ? "bg-sky-500/15 border-sky-400/45 shadow-[0_0_24px_-8px_rgba(56,189,248,0.4)]"
                        : "bg-white/[0.03] border-white/[0.09] hover:bg-white/[0.07]"
                    }`}
                  >
                    <CKBTokenIcon className="w-8 h-8 shrink-0" />
                    <div>
                      <div className="font-mono text-base font-bold text-white">{formatBaseUnits(priceCKB)} CKB</div>
                      <div className="text-[11px] text-slate-400">{durationLabel}</div>
                    </div>
                  </button>
                )}
              </div>
            </div>

            {/* Order Breakdown */}
            <div className="rounded-2xl bg-[#040712]/85 border border-white/[0.09] p-4 space-y-2.5 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>Item</span>
                <span className="font-semibold text-white">{title}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Access period</span>
                <span className="text-slate-200">{durationLabel}</span>
              </div>
              {previewSplit && (
                <>
                  <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between">
                    <span className="text-slate-400">Revenue split</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                      {(asset === "SUSD" ? previewSplit.supportsAtomicSUSD : previewSplit.supportsAtomicCKB)
                        ? "Atomic Direct Split (1 tx)"
                        : "Treasury + Creator Ledger"}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Expert Creator ({previewSplit.creatorPct}%)</span>
                    <span className="font-mono text-emerald-300 font-semibold">
                      {formatBaseUnits(previewCreatorBase)} {asset}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Platform Fee ({previewSplit.platformPct}%)</span>
                    <span className="font-mono">
                      {formatBaseUnits(previewPlatformBase)} {asset}
                    </span>
                  </div>
                </>
              )}
              <div className="pt-2.5 border-t border-white/[0.08] flex justify-between items-baseline">
                <span className="font-semibold text-white">Total due</span>
                <span className="font-mono text-lg font-bold text-white">
                  {formatBaseUnits(activeAmountBase)} <span className={asset === "SUSD" ? "text-amber-300" : "text-sky-300"}>{asset}</span>
                </span>
              </div>
            </div>

            {/* Wallet Readiness Check — fixed min-height + skeleton prevents vertical jump */}
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-3 min-h-[62px] flex flex-wrap items-center justify-between gap-2 text-xs">
              {wallet ? (
                balLoaded && walletAddr ? (
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-slate-200">
                      <span className={`w-2 h-2 rounded-full ${balanceCheck.ok ? "bg-emerald-400" : "bg-amber-400"}`} />
                      <span className="font-mono text-sky-300 tabular-nums">
                        {walletAddr.slice(0, 8)}…{walletAddr.slice(-6)}
                      </span>
                      <button
                        type="button"
                        onClick={fetchBalances}
                        className="text-slate-400 hover:text-white"
                        title="Refresh balance"
                      >
                        <RefreshCw className={`w-3 h-3 ${loadingBal ? "animate-spin" : ""}`} />
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                      Balance: {(Number(ckbBal) / 1e8).toFixed(2)} CKB · {(Number(susdBal) / 1e8).toFixed(2)} SUSD
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="w-32 h-3.5 rounded-md bg-white/[0.08] animate-pulse" />
                    <div className="w-44 h-3 rounded-md bg-white/[0.06] animate-pulse" />
                  </div>
                )
              ) : (
                <span className="text-slate-400 text-[11px]">Connect wallet now or on the next step</span>
              )}
              <div className="flex items-center gap-2">
                {!wallet && (
                  <button
                    type="button"
                    onClick={openWallet}
                    className="h-8 px-3 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200 text-[11px] font-medium hover:bg-sky-500/25 transition"
                  >
                    Connect Wallet
                  </button>
                )}
                <a
                  href={asset === "SUSD" ? susdFaucetUrl : ckbFaucetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="h-8 inline-flex items-center gap-1 px-3 rounded-full bg-white/[0.05] border border-white/[0.09] text-amber-200 text-[11px] hover:bg-white/[0.1] transition"
                >
                  Faucet <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleContinueFromStep1}
              className="w-full h-11 rounded-2xl btn-luminous text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Creating order...
                </>
              ) : (
                <>
                  <span>Continue to Payment</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        )}

        {/* =================================================================
            STEP 2: SIGN & SEND PAYMENT
           ================================================================= */}
        {step === 2 && order && (
          <div className="space-y-5 animate-fade-up">
            {/* Order Lock Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#040712]/80 border border-white/[0.08] text-xs">
              <span className="font-mono text-slate-400">
                Order <span className="text-white">{order.id}</span>
              </span>
              {countdownLabel && (
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-mono">
                  <Clock className="w-3.5 h-3.5" /> {countdownLabel}
                </span>
              )}
            </div>

            {/* Method Toggle: Direct Wallet vs Manual Hash */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-black/50 border border-white/[0.08] text-xs">
              <button
                type="button"
                onClick={() => {
                  setPayMethod("wallet");
                  setErrorMsg("");
                }}
                className={`h-9 rounded-xl font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                  payMethod === "wallet" ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                <Wallet className="w-3.5 h-3.5 text-sky-300" /> Direct Wallet
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayMethod("manual");
                  setErrorMsg("");
                }}
                className={`h-9 rounded-xl font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                  payMethod === "manual" ? "bg-white/[0.12] text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-300" /> Manual Transfer
              </button>
            </div>

            {/* Transfer Details Box */}
            <div className="rounded-2xl bg-[#040712]/85 border border-white/[0.09] p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Exact amount</span>
                <span className="font-mono text-base font-bold text-white flex items-center gap-1.5">
                  {order.asset === "SUSD" ? <SUSDTokenIcon className="w-4 h-4" /> : <CKBTokenIcon className="w-4 h-4" />}
                  {formatBaseUnits(order.amountBase)} {order.asset}
                </span>
              </div>

              {order.split && order.split.splitMode === "onchain_split" && order.split.creatorWallet ? (
                <div className="pt-2.5 border-t border-white/[0.07] space-y-2.5">
                  <div className="text-[11px] text-emerald-300 font-medium">
                    Atomic 1-Transaction Split (2 outputs in 1 signature):
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-500/[0.06] border border-emerald-400/20 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-200">
                        Output 1 · Creator ({order.split.creatorPct}%)
                      </span>
                      <span className="font-mono font-semibold text-emerald-300">
                        {formatBaseUnits(order.split.creatorShareBase)} {order.asset}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-400 truncate">{order.split.creatorWallet}</span>
                      <button
                        type="button"
                        onClick={() => copyText(order.split!.creatorWallet!, "creator address")}
                        className="text-sky-300 hover:text-white shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">
                        Output 2 · Platform ({order.split.platformPct}%)
                      </span>
                      <span className="font-mono font-semibold text-amber-200">
                        {formatBaseUnits(order.split.platformFeeBase)} {order.asset}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-400 truncate">{order.treasuryAddress}</span>
                      <button
                        type="button"
                        onClick={() => copyText(order.treasuryAddress, "treasury address")}
                        className="text-sky-300 hover:text-white shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="pt-2.5 border-t border-white/[0.07] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Recipient (Treasury)</span>
                    <button
                      type="button"
                      onClick={() => copyText(order.treasuryAddress, "treasury address")}
                      className="inline-flex items-center gap-1 text-sky-300 hover:text-white"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-sky-300 break-all">{order.treasuryAddress}</div>
                </div>
              )}
            </div>

            {payMethod === "wallet" ? (
              <div className="space-y-3">
                {wallet && !balanceCheck.ok && (
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 flex items-center justify-between gap-2">
                    <span>{balanceCheck.warning}</span>
                    <a
                      href={order.asset === "SUSD" ? susdFaucetUrl : ckbFaucetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 underline font-semibold"
                    >
                      Get Test {order.asset}
                    </a>
                  </div>
                )}
                {statusMsg && busy && (
                  <div className="text-xs text-sky-200 flex items-center justify-center gap-2 py-1">
                    <Loader2 className="w-4 h-4 animate-spin" /> {statusMsg}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDirectWalletPay}
                  className="w-full h-11 rounded-2xl btn-luminous text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Waiting for Wallet...
                    </>
                  ) : wallet && walletAddr ? (
                    <>
                      <Wallet className="w-4 h-4" /> Sign &amp; Pay {formatBaseUnits(order.amountBase)} {order.asset}
                    </>
                  ) : (
                    <>
                      <Wallet className="w-4 h-4" /> Connect CKB Wallet
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <TextInput
                  label="Transaction hash (0x...)"
                  mono
                  value={manualTx}
                  onChange={(e) => {
                    setManualTx(e.target.value);
                    setErrorMsg("");
                  }}
                  placeholder="Paste 66-character CKB transaction hash..."
                />
                <button
                  type="button"
                  disabled={busy || !manualTx.trim()}
                  onClick={handleSubmitManualTx}
                  className="w-full h-11 rounded-2xl btn-gold text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  Verify Transaction On-Chain
                </button>
              </div>
            )}

            {!resumeOrder && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStep(1);
                  setErrorMsg("");
                }}
                className="w-full h-9 rounded-xl text-xs text-slate-400 hover:text-white inline-flex items-center justify-center gap-1.5 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Change payment asset
              </button>
            )}
          </div>
        )}

        {/* =================================================================
            STEP 3: ON-CHAIN CONFIRMATION TRACKER
           ================================================================= */}
        {step === 3 && order && (
          <div className="space-y-5 animate-fade-up">
            <div className="flex flex-col items-center text-center py-3 space-y-3">
              <div className="relative w-16 h-16 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-sky-400/20" />
                <div className="absolute inset-0 rounded-full border-2 border-t-sky-400 border-r-amber-300 animate-spin" />
                <Loader2 className="w-6 h-6 text-sky-300 animate-spin" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-white">Confirming on CKB Testnet</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-sm">
                  {statusMsg || "Usually confirms in 10–25 seconds. We verify automatically every 4 seconds."}
                </p>
              </div>
            </div>

            {/* Live Milestones */}
            <div className="rounded-2xl bg-[#040712]/85 border border-white/[0.09] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-emerald-300">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" /> Order created
                </span>
                <span className="font-mono text-slate-400">{order.id}</span>
              </div>
              <div className="flex items-center justify-between text-emerald-300">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" /> Transaction broadcast
                </span>
                {order.txHash && (
                  <a
                    href={`${explorerTxPrefix}${order.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-sky-300 hover:underline inline-flex items-center gap-1"
                  >
                    {order.txHash.slice(0, 10)}…{order.txHash.slice(-6)} <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="flex items-center justify-between text-sky-200">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Block commitment
                </span>
                <span className="font-mono text-amber-200">
                  {order.txStatus || "pending"} · {elapsedSec}s
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleManualCheckNow}
                className="flex-1 h-10 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-semibold text-white inline-flex items-center justify-center gap-2 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} /> Check Now
              </button>
              {order.status === "failed" && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg("");
                    setStep(2);
                  }}
                  className="flex-1 h-10 rounded-2xl btn-luminous text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                >
                  Retry Payment
                </button>
              )}
            </div>
          </div>
        )}

        {/* =================================================================
            STEP 4: CONFIRMED & RECEIPT
           ================================================================= */}
        {step === 4 && order && (
          <div className="space-y-5 animate-fade-up">
            <div className="flex flex-col items-center text-center py-2 space-y-2.5">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shadow-[0_0_40px_rgba(52,211,153,0.35)]">
                <CheckCircle2 className="w-8 h-8 text-emerald-300" />
              </div>
              <h3 className="font-display text-2xl font-bold text-white">Payment Confirmed!</h3>
              <p className="text-xs text-slate-300">
                {title} is now active on your account ({durationLabel}).
              </p>
            </div>

            <div className="rounded-2xl bg-[#040712]/85 border border-emerald-400/25 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Receipt ID</span>
                <span className="font-mono text-white">{order.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Total Paid</span>
                <span className="font-mono font-bold text-emerald-300">
                  {formatBaseUnits(order.amountBase)} {order.asset}
                </span>
              </div>
              {order.split && (
                <>
                  <div className="flex justify-between text-slate-300">
                    <span>Creator Share ({order.split.creatorPct}%)</span>
                    <span className="font-mono text-emerald-300">
                      {formatBaseUnits(order.split.creatorShareBase)} {order.asset}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Platform Fee ({order.split.platformPct}%)</span>
                    <span className="font-mono">
                      {formatBaseUnits(order.split.platformFeeBase)} {order.asset}
                    </span>
                  </div>
                </>
              )}
              {order.txHash && (
                <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between">
                  <span className="text-slate-400">On-Chain Tx</span>
                  <a
                    href={`${explorerTxPrefix}${order.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-sky-300 hover:underline inline-flex items-center gap-1"
                  >
                    {order.txHash.slice(0, 12)}…{order.txHash.slice(-6)} <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                onSuccessCta?.();
              }}
              className="w-full h-11 rounded-2xl btn-luminous text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <span>{successCtaLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
