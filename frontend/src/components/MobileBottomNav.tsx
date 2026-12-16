import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  AdminVaultShieldIcon,
  ExploreOrbitIcon,
  RevenueSplitIcon,
  StudioHubIcon,
} from "./BrandIcons";

export function MobileBottomNav() {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return null;
  if (location.pathname === "/auth" || location.pathname.startsWith("/p/")) return null;

  const isAdmin = user.role === "admin" || user.role === "super_admin";

  const items = [
    {
      to: "/",
      label: "Explore",
      icon: ExploreOrbitIcon,
      active: location.pathname === "/",
    },
    {
      to: "/dashboard",
      label: "Studio",
      icon: StudioHubIcon,
      active: location.pathname === "/dashboard" || location.pathname.startsWith("/studio/"),
    },
    {
      to: "/billing",
      label: "Plans",
      icon: RevenueSplitIcon,
      active: location.pathname === "/billing",
    },
    ...(isAdmin
      ? [
          {
            to: "/admin",
            label: "Admin",
            icon: AdminVaultShieldIcon,
            active: location.pathname === "/admin",
          },
        ]
      : []),
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 inset-x-0 z-40 lg:hidden pb-safe border-t border-white/[0.1] bg-[#040712]/90 backdrop-blur-2xl shadow-[0_-12px_32px_rgba(0,0,0,0.65)]"
    >
      <div className="flex items-center justify-around h-16 px-2">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`relative flex-1 h-12 flex flex-col items-center justify-center gap-1 rounded-2xl transition-all ${
                item.active ? "text-white" : "text-slate-400 opacity-75 active:opacity-100"
              }`}
            >
              {item.active && (
                <span className="absolute top-0.5 w-7 h-[2.5px] rounded-full bg-gradient-to-r from-sky-400 to-amber-300" />
              )}
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium leading-none">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
