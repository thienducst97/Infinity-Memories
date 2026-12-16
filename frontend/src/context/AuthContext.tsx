import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { ccc } from "@ckb-ccc/connector-react";
import { api } from "../lib/api";
import type { HealthInfo, UsageCounters, User } from "../lib/types";

interface AuthCtx {
  user: User | null;
  usage: UsageCounters | null;
  health: HealthInfo | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Context = createContext<AuthCtx>({
  user: null,
  usage: null,
  health: null,
  loading: true,
  refresh: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { disconnect } = ccc.useCcc();
  const [user, setUser] = useState<User | null>(null);
  const [usage, setUsage] = useState<UsageCounters | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [h, me] = await Promise.allSettled([api.health(), api.me()]);
      if (h.status === "fulfilled") setHealth(h.value);
      if (me.status === "fulfilled") {
        setUser(me.value.user);
        setUsage(me.value.usage);
      } else {
        setUser(null);
        setUsage(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      try {
        await disconnect();
      } catch {
        // Ignore disconnect errors if no wallet was connected
      }
      setUser(null);
      setUsage(null);
    }
  }, [disconnect]);

  return (
    <Context.Provider value={{ user, usage, health, loading, refresh, logout }}>
      {children}
    </Context.Provider>
  );
}

export function useAuth() {
  return useContext(Context);
}
