import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { Navbar } from "./components/Navbar";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { Landing } from "./pages/Landing";
import { AuthPage } from "./pages/AuthPage";
import { Dashboard } from "./pages/Dashboard";
import { MemoryStudio } from "./pages/MemoryStudio";
import { ChatRoom } from "./pages/ChatRoom";
import { Billing } from "./pages/Billing";
import { Admin } from "./pages/Admin";
import { InfinityBrandMark } from "./components/BrandIcons";
import { AmbientBackdrop } from "./components/AmbientBackdrop";
import { ToastProvider } from "./components/ui/Toast";
import { ConfirmProvider } from "./components/ui/ConfirmModal";

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="py-24 text-center text-sm text-slate-400">Opening your space...</div>;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="py-24 text-center text-sm text-slate-400">Checking access...</div>;
  if (!user || (user.role !== "admin" && user.role !== "super_admin")) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const id = hash.replace(/^#/, "");
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    }
  }, [pathname, hash]);
  return null;
}

function AppShell() {
  const { user } = useAuth();
  const location = useLocation();
  const isAuthPage = location.pathname === "/auth";
  const isChatPage = location.pathname.startsWith("/p/");
  const hasBottomNav = Boolean(user) && !isAuthPage && !isChatPage;

  return (
    <div className="relative min-h-[100dvh] flex flex-col noise-bg">
      <AmbientBackdrop />
      <ScrollToTop />
      <div className="relative z-10 flex flex-col min-h-[100dvh]">
        {!isAuthPage && <Navbar />}
        <main className="flex-1 flex flex-col">
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/p/:slug" element={<ChatRoom />} />
            <Route
              path="/dashboard"
              element={
                <RequireAuth>
                  <Dashboard />
                </RequireAuth>
              }
            />
            <Route
              path="/studio/:id"
              element={
                <RequireAuth>
                  <MemoryStudio />
                </RequireAuth>
              }
            />
            <Route
              path="/billing"
              element={
                <RequireAuth>
                  <Billing />
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAdmin>
                  <Admin />
                </RequireAdmin>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        {!isAuthPage && (
          <footer
            className={`border-t border-white/[0.08] bg-[#03060F]/75 backdrop-blur-xl py-6 sm:py-12 px-4 sm:px-6 text-xs text-slate-400 ${
              isChatPage ? "hidden lg:block" : ""
            } ${hasBottomNav ? "pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-12" : "pb-[calc(1.75rem+env(safe-area-inset-bottom))] sm:pb-12"}`}
          >
            {/* Compact Single-Block Mobile Footer */}
            <div className="sm:hidden space-y-3 text-center">
              <div className="inline-flex items-center gap-2">
                <InfinityBrandMark className="w-6 h-6" />
                <span className="font-display text-white font-bold tracking-tight text-xs">INFINITY MEMORIES</span>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px]">
                <a href="/#sanctuaries" className="hover:text-sky-300">Explore</a>
                <a href="/#pricing" className="hover:text-sky-300">Pricing</a>
                <a href="https://faucet.nervos.org/" target="_blank" rel="noreferrer" className="hover:text-sky-300">CKB Faucet ↗</a>
                <a href="https://susd.truthixify.dev/" target="_blank" rel="noreferrer" className="hover:text-amber-300">SUSD Faucet ↗</a>
              </div>
              <div className="text-[10.5px] text-slate-500">© {new Date().getFullYear()} Infinity Memories · Nervos CKB</div>
            </div>

            {/* Full 4-Column Desktop Footer */}
            <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-8 max-w-7xl mx-auto">
              <div className="space-y-3 sm:col-span-2 lg:col-span-1">
                <div className="flex items-center gap-2.5">
                  <InfinityBrandMark className="w-8 h-8" />
                  <span className="font-display text-white font-bold tracking-tight text-sm">
                    INFINITY MEMORIES
                  </span>
                </div>
                <p className="text-slate-400 leading-relaxed max-w-xs">
                  Living memories &amp; paid domain experts on Nervos CKB.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="text-white font-semibold text-xs uppercase tracking-wider">Platform</div>
                <div className="flex flex-col gap-2">
                  <a href="/#how-it-works" className="hover:text-sky-300 transition">How It Works</a>
                  <a href="/#sanctuaries" className="hover:text-sky-300 transition">Living Memories &amp; Experts</a>
                  <a href="/#creator-economy" className="hover:text-sky-300 transition">Creator Revenue Split</a>
                  <a href="/#pricing" className="hover:text-sky-300 transition">Plans &amp; Pricing</a>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-white font-semibold text-xs uppercase tracking-wider">Featured Profiles</div>
                <div className="flex flex-col gap-2">
                  <a href="/p/albert-einstein" className="hover:text-amber-300 transition">Albert Einstein (1879–1955)</a>
                  <a href="/p/leonardo-da-vinci" className="hover:text-violet-300 transition">Leonardo da Vinci (1452–1519)</a>
                  <a href="/#sanctuaries" className="hover:text-sky-300 transition">Explore All Profiles</a>
                  <a href="/auth" className="hover:text-white transition">Create Your Own Profile</a>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-white font-semibold text-xs uppercase tracking-wider">CKB Testnet Network</div>
                <div className="flex flex-col gap-2">
                  <a href="https://faucet.nervos.org/" target="_blank" rel="noreferrer" className="hover:text-sky-300 transition">
                    Nervos CKB Testnet Faucet ↗
                  </a>
                  <a href="https://susd.truthixify.dev/" target="_blank" rel="noreferrer" className="hover:text-amber-300 transition">
                    SUSD Testnet Faucet ↗
                  </a>
                  <a href="https://pudge.explorer.nervos.org/" target="_blank" rel="noreferrer" className="hover:text-white transition">
                    Pudge Block Explorer ↗
                  </a>
                </div>
              </div>
            </div>

            <div className="hidden sm:flex max-w-7xl mx-auto mt-10 pt-6 border-t border-white/[0.07] flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500">
              <span>© {new Date().getFullYear()} Infinity Memories. Where stories, voices, and mastery endure.</span>
              <span>Powered by Nervos CKB &amp; SUSD Testnet</span>
            </div>
          </footer>
        )}
        <MobileBottomNav />
      </div>
    </div>
  );
}

const DEFAULT_CKB_CLIENT = new ccc.ClientPublicTestnet();
const CKB_CLIENT_OPTIONS = [{ name: "CKB Testnet", client: DEFAULT_CKB_CLIENT }];

export default function App() {
  return (
    <ccc.Provider defaultClient={DEFAULT_CKB_CLIENT} clientOptions={CKB_CLIENT_OPTIONS}>
      <AuthProvider>
        <ToastProvider>
          <ConfirmProvider>
            <BrowserRouter>
              <AppShell />
            </BrowserRouter>
          </ConfirmProvider>
        </ToastProvider>
      </AuthProvider>
    </ccc.Provider>
  );
}
