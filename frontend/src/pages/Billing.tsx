import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ccc } from "@ckb-ccc/connector-react";
import {
  ExternalLink,
  RefreshCw,
  Check,
  Link2,
  CheckCircle2,
  Unlink,
  ArrowRight,
} from "lucide-react";
import { api, formatBaseUnits } from "../lib/api";
import { friendlyModelQuality, friendlyOrderStatus, friendlyTierName } from "../lib/labels";
import { getWalletSUSDBalance } from "../lib/ckb";
import type { PaymentOrder, Tier } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { LinkAccountBanner } from "../components/LinkAccountBanner";
import { SpotlightCard } from "../components/SpotlightCard";
import { CKBTokenIcon, SUSDTokenIcon, TierCrestIcon, SoulAnchorIcon, WalletVaultIcon } from "../components/BrandIcons";
import { PaymentStepperModal, type CheckoutOrder } from "../components/PaymentStepperModal";
import { useToast } from "../components/ui/Toast";

function toCheckoutOrder(o: PaymentOrder): CheckoutOrder {
  return {
    id: o.id,
    asset: o.asset,
    amountBase: o.amount_base,
    treasuryAddress: o.treasury_address,
    status: o.status,
    txHash: o.tx_hash || undefined,
    txStatus: o.tx_status || undefined,
    errorMessage: o.error_message || undefined,
    expiresAt: o.expires_at,
    confirmedAt: o.confirmed_at,
  };
}

export function Billing() {
  const { user, health, refresh } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { wallet, open, signerInfo } = ccc.useCcc();

  const [tiers, setTiers] = useState<Tier[]>([]);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [asset, setAsset] = useState<"SUSD" | "CKB">("SUSD");
  const [walletAddr, setWalletAddr] = useState("");
  const [ckbBalRaw, setCkbBalRaw] = useState<bigint>(0n);
  const [susdBalRaw, setSusdBalRaw] = useState<bigint>(0n);
  const [balLoaded, setBalLoaded] = useState(false);
  const [loadingBal, setLoadingBal] = useState(false);
  const [linkingWallet, setLinkingWallet] = useState(false);

  // 4-step Checkout Modal State
  const [checkoutTier, setCheckoutTier] = useState<Tier | null>(null);
  const [resumeOrder, setResumeOrder] = useState<CheckoutOrder | null>(null);

  const load = async () => {
    const [t, o] = await Promise.all([api.tiers(), api.myPayments()]);
    setTiers(t.tiers || []);
    setOrders(o.orders || []);
  };

  const refreshWalletBalances = async (signer = signerInfo?.signer) => {
    if (!signer) {
      setWalletAddr("");
      setCkbBalRaw(0n);
      setSusdBalRaw(0n);
      setBalLoaded(false);
      setLoadingBal(false);
      return;
    }
    setLoadingBal(true);
    try {
      const addr = await signer.getRecommendedAddress();
      const [bal, sb] = await Promise.all([
        signer.getBalance().catch(() => 0n),
        getWalletSUSDBalance(signer).catch(() => 0n),
      ]);
      // Batch address + balances together so the UI updates in one clean frame without double-jumping
      setWalletAddr(addr);
      setCkbBalRaw(bal);
      setSusdBalRaw(sb);
      setBalLoaded(true);
    } catch {
      // ignore transient RPC errors
    } finally {
      setLoadingBal(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  useEffect(() => {
    refreshWalletBalances(signerInfo?.signer);
  }, [signerInfo]);

  const isLinked = Boolean(walletAddr && user?.wallet_address && user.wallet_address === walletAddr);
  const platformPct = Math.round((health?.default_platform_fee_bps ?? 2000) / 100);
  const creatorPct = 100 - platformPct;

  const linkWalletToAccount = async (addrToSave: string) => {
    if (!user) return;
    setLinkingWallet(true);
    try {
      await api.updateProfile({
        display_name: user.display_name,
        wallet_address: addrToSave,
      });
      await refresh();
      if (addrToSave) {
        toast.success(`Wallet linked to your account (also default for ${creatorPct}% Expert payouts).`);
      } else {
        toast.info("Unlinked saved wallet from your account.");
      }
    } catch (ex: any) {
      toast.error(ex.message || "Could not update wallet link");
    } finally {
      setLinkingWallet(false);
    }
  };

  const openTierCheckout = (t: Tier) => {
    setResumeOrder(null);
    setCheckoutTier(t);
  };

  const openResumeOrder = (o: PaymentOrder) => {
    const matched = tiers.find((t) => t.id === o.target_tier_id) || {
      id: o.target_tier_id,
      name: friendlyTierName(o.target_tier_id),
      description: "",
      max_agents: 0,
      max_memories: 0,
      daily_messages: 0,
      claude_model: "",
      allow_anchor: false,
      allow_voice: false,
      allow_privacy_scopes: false,
      price_ckb_shannons: o.asset === "CKB" ? o.amount_base : 0,
      price_susd_base: o.asset === "SUSD" ? o.amount_base : 0,
      duration_days: 30,
      is_active: true,
      sort_order: 0,
    };
    setResumeOrder(toCheckoutOrder(o));
    setCheckoutTier(matched);
  };

  const ckbDisplay = (Number(ckbBalRaw) / 1e8).toFixed(2);
  const susdDisplay = (Number(susdBalRaw) / 1e8).toFixed(2);

  return (
    <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-4 sm:py-10 space-y-4 sm:space-y-8">
      {/* Header & Wallet Connection + Account Link Bar */}
      <div className="surface-elevated rounded-[24px] sm:rounded-[32px] p-4 sm:p-8 space-y-3.5 sm:space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-5">
          <div>
            <div className="inline-flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-amber-300 font-medium">
              <CKBTokenIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <SUSDTokenIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>CKB &amp; SUSD On-Chain Billing</span>
            </div>
            <h1 className="font-display text-xl sm:text-4xl font-bold text-white mt-1 sm:mt-1.5 tracking-tight">
              Plans &amp; Wallet Billing
            </h1>
            <p className="hidden sm:block text-xs text-slate-400 mt-1.5">
              Upgrade with guided 4-step on-chain checkout using JoyID, MetaMask, or manual transfer.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={open}
              className="col-span-2 sm:col-span-1 h-9 sm:h-10 sm:min-w-[168px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 rounded-full font-semibold text-xs btn-luminous text-white whitespace-nowrap"
            >
              <WalletVaultIcon className="w-4 h-4 shrink-0" />
              <span>{wallet ? "Switch Wallet" : "Connect CKB Wallet"}</span>
            </button>

            <a
              href={health?.susd_faucet || "https://susd.truthixify.dev/"}
              target="_blank"
              rel="noreferrer"
              className="h-9 sm:h-10 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 rounded-full text-xs font-medium bg-amber-400/10 border border-amber-400/30 text-amber-200 hover:bg-amber-400/20 transition whitespace-nowrap"
            >
              <SUSDTokenIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> Test SUSD <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={health?.ckb_faucet || "https://faucet.nervos.org/"}
              target="_blank"
              rel="noreferrer"
              className="h-9 sm:h-10 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 rounded-full text-xs font-medium bg-sky-500/10 border border-sky-400/30 text-sky-200 hover:bg-sky-500/20 transition whitespace-nowrap"
            >
              <CKBTokenIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> Test CKB <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Wallet Status & Account Linking Strip — locked min-height & skeleton prevent layout shift */}
        <div className="rounded-2xl bg-[#040712]/80 border border-white/[0.08] p-3 sm:p-4 sm:min-h-[74px] flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4 text-xs">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-h-[22px]">
              <span className="text-slate-400 font-medium">Wallet:</span>
              {wallet ? (
                balLoaded && walletAddr ? (
                  <>
                    <span className="font-mono text-sky-300 tabular-nums">
                      {walletAddr.slice(0, 10)}…{walletAddr.slice(-8)}
                    </span>
                    <span className="text-white/20">|</span>
                    <span className="font-mono text-slate-100 tabular-nums">{ckbDisplay} CKB</span>
                    <span className="font-mono text-amber-300 tabular-nums">{susdDisplay} SUSD</span>
                    <button
                      type="button"
                      onClick={() => refreshWalletBalances()}
                      disabled={loadingBal}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition"
                      title="Refresh balance"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingBal ? "animate-spin text-sky-300" : ""}`} />
                    </button>
                  </>
                ) : (
                  <div className="inline-flex items-center gap-2.5">
                    <span className="inline-block w-36 h-3.5 rounded-md bg-white/[0.08] animate-pulse" />
                    <span className="inline-block w-16 h-3.5 rounded-md bg-white/[0.06] animate-pulse" />
                    <span className="inline-block w-16 h-3.5 rounded-md bg-amber-400/15 animate-pulse" />
                  </div>
                )
              ) : (
                <span className="text-slate-300">Not connected</span>
              )}
            </div>
            <div className="hidden sm:block text-[11px] text-slate-400 min-h-[16px]">
              {user?.wallet_address ? (
                <>
                  Account payout wallet:{" "}
                  <span className="font-mono text-emerald-300 tabular-nums">
                    {user.wallet_address.slice(0, 10)}…{user.wallet_address.slice(-8)}
                  </span>{" "}
                  (used for direct {creatorPct}% Expert payouts)
                </>
              ) : (
                `Optional for paying plans — link your wallet to receive direct ${creatorPct}% Expert Creator payouts.`
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 sm:min-h-[36px] sm:min-w-[160px]">
            {wallet && !balLoaded ? (
              <span className="inline-block w-32 h-9 rounded-full bg-white/[0.05] border border-white/[0.08] animate-pulse" />
            ) : (
              wallet &&
              walletAddr &&
              (isLinked ? (
                <span className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-medium whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Linked to Account
                </span>
              ) : (
                <button
                  type="button"
                  disabled={linkingWallet}
                  onClick={() => linkWalletToAccount(walletAddr)}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 font-medium transition whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {linkingWallet ? "Linking..." : user?.wallet_address ? "Update Linked Wallet" : "Link to Account"}
                </button>
              ))
            )}
            {user?.wallet_address && !user.is_wallet_only && (
              <button
                type="button"
                disabled={linkingWallet}
                onClick={() => linkWalletToAccount("")}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-full bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] hover:border-rose-400/30 text-slate-400 hover:text-rose-200 transition whitespace-nowrap"
                title="Unlink wallet from account"
              >
                <Unlink className="w-3.5 h-3.5" /> Unlink
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Wallet Quick-Start -> Suggest Linking Email Account */}
      <LinkAccountBanner />

      {/* Currency Preview Switcher */}
      <div className="flex items-center justify-center">
        <div className="inline-flex p-1.5 rounded-full surface-panel gap-1">
          <button
            type="button"
            onClick={() => setAsset("SUSD")}
            className={`h-10 inline-flex items-center justify-center gap-2 px-5 rounded-full text-xs font-semibold transition border whitespace-nowrap ${
              asset === "SUSD"
                ? "bg-amber-400/20 text-amber-200 border-amber-400/40 shadow-lg"
                : "text-slate-400 border-transparent hover:text-white"
            }`}
          >
            <SUSDTokenIcon className="w-4 h-4 shrink-0" />
            Pay with SUSD
          </button>
          <button
            type="button"
            onClick={() => setAsset("CKB")}
            className={`h-10 inline-flex items-center justify-center gap-2 px-5 rounded-full text-xs font-semibold transition border whitespace-nowrap ${
              asset === "CKB"
                ? "bg-sky-500/20 text-sky-200 border-sky-400/40 shadow-lg"
                : "text-slate-400 border-transparent hover:text-white"
            }`}
          >
            <CKBTokenIcon className="w-4 h-4 shrink-0" />
            Pay with CKB
          </button>
        </div>
      </div>

      {/* Pricing Cards — aligned flush at bottom */}
      <div className="grid md:grid-cols-3 gap-3.5 sm:gap-6 items-stretch">
        {tiers.map((t) => {
          const isCurrent = user?.tier_id === t.id;
          const isEternal = t.id === "eternal";
          const priceBase = asset === "SUSD" ? t.price_susd_base : t.price_ckb_shannons;
          return (
            <SpotlightCard
              key={t.id}
              variant={isEternal ? "amber" : t.id === "seeker" ? "elevated" : "panel"}
              glowColor={isEternal ? "rgba(245,158,11,0.24)" : "rgba(56,189,248,0.18)"}
              className="rounded-[24px] sm:rounded-[30px] p-4 sm:p-7 h-full"
            >
              <div className="h-full flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3 sm:mb-4">
                    <TierCrestIcon tierId={t.id} className="w-9 h-9 sm:w-11 sm:h-11" />
                    {isCurrent ? (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-medium">
                        Current plan
                      </span>
                    ) : isEternal ? (
                      <span className="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-200 text-[11px] font-medium">
                        Most complete
                      </span>
                    ) : null}
                  </div>

                  <h2 className="font-display text-2xl font-bold text-white">{friendlyTierName(t.id, t.name)}</h2>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed min-h-[34px]">{t.description}</p>

                  <div className="mt-5 pb-5 border-b border-white/[0.08]">
                    {priceBase === 0 ? (
                      <div className="font-display text-4xl font-bold text-white">Free</div>
                    ) : (
                      <div className="flex items-baseline gap-2">
                        <span className="font-display text-4xl font-bold text-white tabular-nums">
                          {formatBaseUnits(priceBase)}
                        </span>
                        <span className={`text-sm font-mono font-semibold ${asset === "SUSD" ? "text-amber-300" : "text-sky-300"}`}>
                          {asset}
                        </span>
                        <span className="text-xs text-slate-400">/ {t.duration_days}d</span>
                      </div>
                    )}
                  </div>

                  <ul className="mt-5 space-y-2.5 text-xs text-slate-200">
                    <TierFeature text={`Up to ${t.max_agents} Memory or Expert ${t.max_agents === 1 ? "profile" : "profiles"}`} />
                    <TierFeature text={`Store up to ${t.max_memories.toLocaleString()} entries`} />
                    <TierFeature text={`${t.daily_messages.toLocaleString()} chats per day`} />
                    <TierFeature text={friendlyModelQuality(t.claude_model)} />
                    <TierFeature
                      text={`Family privacy codes: ${t.allow_privacy_scopes ? "Included" : "Public & private only"}`}
                    />
                    <TierFeature text={`Personal voice cloning: ${t.allow_voice ? "Included" : "Standard voice"}`} />
                    <TierFeature
                      text={`Permanent CKB seal: ${t.allow_anchor ? "Included" : "Not included"}`}
                      highlight={t.allow_anchor}
                    />
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={priceBase === 0}
                  onClick={() => openTierCheckout(t)}
                  className={`mt-7 w-full h-11 px-5 rounded-2xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition whitespace-nowrap ${
                    priceBase === 0
                      ? "bg-white/[0.04] text-slate-500 border border-white/[0.06] cursor-default"
                      : isEternal
                      ? "btn-gold text-slate-950"
                      : "btn-luminous text-white"
                  }`}
                >
                  {priceBase === 0 ? (
                    "Included by default"
                  ) : (
                    <>
                      <span>Upgrade ({formatBaseUnits(priceBase)} {asset})</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </SpotlightCard>
          );
        })}
      </div>

      {/* Payment History */}
      {orders.length > 0 && (
        <div className="surface-panel rounded-[30px] p-5 sm:p-6">
          <h3 className="font-display font-bold text-white mb-4 flex items-center gap-2">
            <SoulAnchorIcon className="w-5 h-5" /> Payment History
          </h3>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden space-y-3">
            {orders.map((o) => (
              <div
                key={o.id}
                className="p-4 rounded-2xl bg-[#040712]/80 border border-white/[0.08] space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white font-semibold">{friendlyTierName(o.target_tier_id)}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] ${
                      o.status === "confirmed"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : o.status === "failed"
                        ? "bg-rose-500/15 text-rose-300"
                        : "bg-white/[0.06] text-slate-300"
                    }`}
                  >
                    {friendlyOrderStatus(o.status)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                  <span className="text-amber-300 font-mono font-semibold">
                    {formatBaseUnits(o.amount_base)} {o.asset}
                  </span>
                  {o.status === "confirmed" && o.tx_hash ? (
                    <a
                      href={`${health?.ckb_explorer_tx || "https://testnet.explorer.nervos.org/transaction/"}${o.tx_hash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-300 hover:underline font-mono inline-flex items-center gap-1"
                    >
                      {o.tx_hash.slice(0, 10)}… <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openResumeOrder(o)}
                      className="h-8 px-3 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-200 font-medium"
                    >
                      {o.status === "confirming" ? "Track →" : "Continue →"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-white/[0.08]">
                <tr>
                  <th className="py-2.5 pr-3">Plan</th>
                  <th className="py-2.5 pr-3">Amount</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">Transaction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 pr-3 text-white font-medium">{friendlyTierName(o.target_tier_id)}</td>
                    <td className="py-3 pr-3 text-amber-300 font-mono">
                      {formatBaseUnits(o.amount_base)} {o.asset}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full ${
                          o.status === "confirmed"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : o.status === "failed"
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-white/[0.06] text-slate-300"
                        }`}
                      >
                        {friendlyOrderStatus(o.status)}
                      </span>
                    </td>
                    <td className="py-3 font-mono">
                      {o.status === "confirmed" && o.tx_hash ? (
                        <a
                          href={`${health?.ckb_explorer_tx || "https://testnet.explorer.nervos.org/transaction/"}${o.tx_hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-300 hover:underline inline-flex items-center gap-1"
                        >
                          {o.tx_hash.slice(0, 14)}… <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openResumeOrder(o)}
                          className="text-amber-300 hover:underline font-sans font-medium"
                        >
                          {o.status === "confirming" ? "Track confirmation →" : "Continue checkout →"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Production 4-Step Checkout Modal */}
      {checkoutTier && (
        <PaymentStepperModal
          open={Boolean(checkoutTier)}
          onClose={() => {
            setCheckoutTier(null);
            setResumeOrder(null);
          }}
          badgeText="Plan Upgrade · CKB Testnet"
          title={`${friendlyTierName(checkoutTier.id, checkoutTier.name)} Plan`}
          subtitle={checkoutTier.description || "Verified directly on Nervos CKB Testnet"}
          durationLabel={`${checkoutTier.duration_days || 30} days`}
          priceSUSD={checkoutTier.price_susd_base}
          priceCKB={checkoutTier.price_ckb_shannons}
          initialAsset={asset}
          resumeOrder={resumeOrder}
          explorerTxPrefix={health?.ckb_explorer_tx}
          ckbFaucetUrl={health?.ckb_faucet}
          susdFaucetUrl={health?.susd_faucet}
          successCtaLabel="Go to My Studio"
          onSuccessCta={() => navigate("/dashboard")}
          onCreateOrder={async (chosenAsset, senderAddr) => {
            const r = await api.createPaymentOrder({
              target_tier_id: checkoutTier.id,
              asset: chosenAsset,
              sender_address: senderAddr,
            });
            await load();
            return toCheckoutOrder(r.order);
          }}
          onVerifyOrder={async (orderId, txHash, senderAddr) => {
            const r = await api.verifyPaymentOrder(orderId, {
              tx_hash: txHash,
              sender_address: senderAddr,
            });
            await load();
            const confirmed = r.order.status === "confirmed";
            if (confirmed) {
              await Promise.all([refresh(), refreshWalletBalances()]);
            }
            return {
              order: toCheckoutOrder(r.order),
              verified: confirmed,
              message:
                r.verification?.error_reason ||
                (confirmed
                  ? "Payment confirmed!"
                  : `Status: ${r.verification?.tx_status || "pending"} — auto-checking every 4s.`),
            };
          }}
        />
      )}
    </div>
  );
}

function TierFeature({ text, highlight }: { text: string; highlight?: boolean }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 w-4 h-4 rounded-full bg-sky-400/15 text-sky-300 flex items-center justify-center shrink-0">
        <Check className="w-2.5 h-2.5" />
      </span>
      <span className={highlight ? "text-emerald-300 font-medium" : ""}>{text}</span>
    </li>
  );
}
