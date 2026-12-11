import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { auth, get, post, setUnauthorizedHandler } from "./api";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  isManager: boolean;
}

const Ctx = createContext<AuthState | null>(null);
const USER_KEY = "acao.user";

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(() => {
    const raw = localStorage.getItem(USER_KEY);
    return raw && auth.token ? (JSON.parse(raw) as User) : null;
  });
  const [loading, setLoading] = useState(!!auth.token);

  const logout = useCallback(() => {
    auth.token = null;
    localStorage.removeItem(USER_KEY);
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!auth.token) return;
    get<User>("/api/auth/me")
      .then((u) => {
        setUser(u);
        localStorage.setItem(USER_KEY, JSON.stringify(u));
      })
      .catch(() => {
        /* sem conexão: mantém o usuário salvo */
      })
      .finally(() => setLoading(false));
  }, [logout]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await post<{ token: string; user: User }>("/api/auth/login", { username, password });
    auth.token = res.token;
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    setUser(res.user);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, login, logout, isManager: user?.role === "manager" }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth fora do AuthProvider");
  return ctx;
}
