import { Link, useLocation, useNavigate } from "react-router-dom";
import { ccc } from "@ckb-ccc/connector-react";
import {
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useEffect, useState } from "react";
import {
  AdminVaultShieldIcon,
  CKBTokenIcon,
  ExploreOrbitIcon,
  InfinityBrandMark,
  RevenueSplitIcon,
  StudioHubIcon,
} from "./BrandIcons";
import { TIER_BADGE_LABELS } from "../lib/labels";

export function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { wallet, open, signerInfo } = ccc.useCcc();
  const [addr, setAddr] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeHash, setActiveHash] = useState("");

  useEffect(() => {
    let active = true;
    if (signerInfo?.signer) {
      signerInfo.signer
        .getRecommendedAddress()
        .then((a) => {
          if (active) setAddr(a);
        })
        .catch(() => {});
    } else {
      setAddr("");
    }
    return () => {
      active = false;
    };
  }, [signerInfo]);

  useEffect(() => {
    setActiveHash(location.hash || "");
  }, [location.hash, location.pathname]);

  const goToSection = (sectionId: string) => {
    setMobileOpen(false);
    setActiveHash(`#${sectionId}`);
    if (location.pathname !== "/") {
      navigate(`/#${sectionId}`);
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    } else {
      window.history.replaceState(null, "", `/#${sectionId}`);
      document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const navLink = (to: string, label: string, icon?: React.ReactNode, exactHome = false) => {
    const active = exactHome
      ? location.pathname === "/" && !activeHash
      : location.pathname === to || (to !== "/" && location.pathname.startsWith(to));
    return (
      <Link
        key={to + label}
        to={to}
        onClick={() => {
          setMobileOpen(false);
          if (exactHome) {
            setActiveHash("");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }}
        className={`relative h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-all ${
          active
            ? "bg-white/[0.1] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
            : "text-slate-300/85 hover:text-white hover:bg-white/[0.05]"
        }`}
      >
        {icon && <span className={active ? "text-sky-300" : "text-slate-400"}>{icon}</span>}
        <span>{label}</span>
        {active && (
          <span className="absolute -bottom-[1px] left-1/2 -translate-x-1/2 w-6 h-[2px] rounded-full bg-gradient-to-r from-sky-400 to-amber-300" />
        )}
      </Link>
    );
  };

  const sectionLink = (sectionId: string, label: string, icon?: React.ReactNode) => {
    const active = location.pathname === "/" && activeHash === `#${sectionId}`;
    return (
      <button
        key={sectionId}
        type="button"
        onClick={() => goToSection(sectionId)}
        className={`relative h-9 inline-flex items-center gap-1.5 px-3.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-all ${
          active
            ? "bg-white/[0.1] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
            : "text-slate-300/85 hover:text-white hover:bg-white/[0.05]"
        }`}
      >
        {icon && <span className={active ? "text-sky-300" : "text-slate-400"}>{icon}</span>}
        <span>{label}</span>
        {active && (
          <span className="absolute -bottom-[1px] left-1/2 -translate-x-1/2 w-6 h-[2px] rounded-full bg-gradient-to-r from-sky-400 to-amber-300" />
        )}
      </button>
    );
  };

  const tierKey = user?.tier?.id || user?.tier_id || "free";

  const navItems = user ? (
    <>
      {navLink("/", "Home", undefined, true)}
      {sectionLink("sanctuaries", "Explore")}
      {navLink("/dashboard", "My Studio", <StudioHubIcon className="w-4 h-4" />)}
      {navLink("/billing", "Plans")}
      {(user.role === "admin" || user.role === "super_admin") &&
        navLink("/admin", "Admin", <AdminVaultShieldIcon className="w-4 h-4" />)}
    </>
  ) : (
    <>
      {navLink("/", "Home", undefined, true)}
      {sectionLink("how-it-works", "How It Works")}
      {sectionLink("sanctuaries", "Memories & Experts", <ExploreOrbitIcon className="w-4 h-4" />)}
      {sectionLink("creator-economy", "Creator Split", <RevenueSplitIcon className="w-4 h-4" />)}
      {sectionLink("pricing", "Pricing")}
    </>
  );

  return (
    <header className="sticky top-0 z-40 pt-safe border-b border-white/[0.08] bg-[#040712]/80 backdrop-blur-2xl">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 sm:h-[68px] flex items-center justify-between gap-2 sm:gap-4">
        <Link
          to="/"
          onClick={() => {
            setMobileOpen(false);
            setActiveHash("");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className="flex items-center gap-2 sm:gap-3 group shrink-0 min-w-0"
        >
          <InfinityBrandMark className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 transition-transform duration-300 group-hover:scale-105" />
          <div className="min-w-0">
            <div className="font-display font-bold tracking-tight text-[13px] sm:text-[15px] text-white leading-none flex items-center gap-1">
              <span>INFINITY</span>
              <span className="bg-gradient-to-r from-sky-300 via-indigo-300 to-amber-300 bg-clip-text text-transparent">
                MEMORIES
              </span>
            </div>
            <div className="hidden sm:block text-[11px] text-slate-400/90 mt-1">
              Living memories &amp; expert minds
            </div>
          </div>
        </Link>

        <nav className="hidden lg:flex items-center gap-0.5 p-1 rounded-full bg-white/[0.035] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          {navItems}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={open}
            className="h-9 min-w-0 sm:min-w-[164px] inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 rounded-full text-xs font-medium whitespace-nowrap border border-sky-400/30 bg-sky-500/[0.1] text-sky-200 hover:bg-sky-500/20 hover:border-sky-400/50 transition"
            title={addr || "Connect CKB Wallet"}
          >
            <CKBTokenIcon className="w-4 h-4 shrink-0" />
            {wallet && !addr ? (
              <span className="inline-block w-14 sm:w-24 h-3 rounded-full bg-sky-300/20 animate-pulse" />
            ) : (
              <>
                <span className={`hidden sm:inline ${wallet && addr ? "font-mono tabular-nums" : ""}`}>
                  {wallet && addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "Connect CKB Wallet"}
                </span>
                <span className={`sm:hidden ${wallet && addr ? "font-mono tabular-nums text-[11px]" : "text-[11px]"}`}>
                  {wallet && addr ? `${addr.slice(0, 4)}…${addr.slice(-3)}` : "Wallet"}
                </span>
              </>
            )}
          </button>

          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/dashboard"
                className="hidden sm:inline-flex h-9 items-center gap-2 pl-2 pr-2.5 rounded-full bg-white/[0.05] border border-white/[0.09] hover:border-white/20 transition text-xs whitespace-nowrap"
              >
                <span className="w-5 h-5 rounded-full bg-gradient-to-br from-sky-400 to-amber-400 text-[#03050B] font-bold inline-flex items-center justify-center text-[10px] shrink-0">
                  {user.display_name.slice(0, 1).toUpperCase()}
                </span>
                <span className="text-slate-200 font-medium max-w-[120px] truncate">{user.display_name}</span>
                <span className="h-5 px-2 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 text-[10px] font-medium inline-flex items-center leading-none">
                  {TIER_BADGE_LABELS[tierKey] || tierKey}
                </span>
              </Link>
              <button
                onClick={async () => {
                  await logout();
                  navigate("/");
                }}
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.05] border border-white/[0.09] text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 hover:border-rose-400/30 transition shrink-0"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              className="h-9 inline-flex items-center justify-center px-3.5 sm:px-4 rounded-full text-xs font-semibold btn-luminous text-white whitespace-nowrap"
            >
              Sign in
            </Link>
          )}

          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-full bg-white/[0.05] border border-white/[0.09] text-slate-300 hover:bg-white/10 shrink-0"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden px-4 pb-5 pt-3 border-t border-white/[0.07] bg-[#050916]/95 backdrop-blur-2xl space-y-3 animate-fade-up">
          {user && (
            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 to-amber-400 text-[#03050B] font-bold inline-flex items-center justify-center text-xs shrink-0">
                  {user.display_name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{user.display_name}</div>
                  <div className="text-[11px] text-slate-400 truncate font-mono">
                    {user.is_wallet_only && user.wallet_address
                      ? `${user.wallet_address.slice(0, 8)}…${user.wallet_address.slice(-6)}`
                      : user.email}
                  </div>
                </div>
              </div>
              <span className="h-6 px-2.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 text-[10px] font-semibold inline-flex items-center shrink-0">
                {TIER_BADGE_LABELS[tierKey] || tierKey}
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">{navItems}</div>

          {user && (
            <div className="pt-2 border-t border-white/[0.07]">
              <button
                type="button"
                onClick={async () => {
                  setMobileOpen(false);
                  await logout();
                  navigate("/");
                }}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-500/10 border border-rose-400/25 text-rose-200 text-xs font-medium hover:bg-rose-500/20 transition"
              >
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
