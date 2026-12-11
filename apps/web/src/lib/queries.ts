import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { io } from "socket.io-client";
import { toast } from "sonner";
import { API_BASE, flush, get } from "./api";
import { applyOutbox, outbox } from "./offline";
import type { Addon, Board, CashDetail, ConsoleType, Customer, Game, Product, Settings, Station } from "./types";

export const keys = {
  board: ["board"] as const,
  catalog: (name: string) => ["catalog", name] as const,
};

/** Fila offline (re-renderiza quando muda). */
export function useOutbox() {
  useSyncExternalStore(outbox.subscribe, outbox.version);
  return { pending: outbox.pending(), failed: outbox.failed() };
}

/** Painel: o que veio do servidor (ou do cache) + o que está na fila offline. */
export function useBoard() {
  const qc = useQueryClient();
  const { pending } = useOutbox();
  return useQuery({
    queryKey: keys.board,
    queryFn: async () => {
      const b = await get<Board>("/api/board");
      // Diferença entre o relógio do servidor e o do aparelho (vale mesmo com o cache antigo).
      return { ...b, clockOffset: b.serverTime - Date.now() };
    },
    refetchInterval: 30_000,
    select: (b) =>
      applyOutbox(b, pending, {
        products: qc.getQueryData<Product[]>(keys.catalog("products")) ?? [],
        addons: qc.getQueryData<Addon[]>(keys.catalog("addons")) ?? [],
        games: qc.getQueryData<Game[]>(keys.catalog("games")) ?? [],
        customers: qc.getQueryData<Customer[]>(keys.catalog("customers")) ?? [],
      }),
  });
}

export const useConsoleTypes = () =>
  useQuery({ queryKey: keys.catalog("console-types"), queryFn: () => get<ConsoleType[]>("/api/console-types") });
export const useStations = () =>
  useQuery({ queryKey: keys.catalog("stations"), queryFn: () => get<Station[]>("/api/stations") });
export const useGames = () => useQuery({ queryKey: keys.catalog("games"), queryFn: () => get<Game[]>("/api/games") });
export const useAddons = () => useQuery({ queryKey: keys.catalog("addons"), queryFn: () => get<Addon[]>("/api/addons") });
export const useProducts = () =>
  useQuery({ queryKey: keys.catalog("products"), queryFn: () => get<Product[]>("/api/products") });
export const useCustomers = () =>
  useQuery({ queryKey: keys.catalog("customers"), queryFn: () => get<Customer[]>("/api/customers") });
/** Caixa aberto agora ({ register: null } quando fechado). */
export const useCash = () =>
  useQuery({
    queryKey: ["cash"],
    queryFn: () => get<CashDetail | { register: null }>("/api/cash/current"),
    refetchInterval: 60_000,
  });

export const useSettings = () =>
  useQuery({ queryKey: keys.catalog("settings"), queryFn: () => get<Settings>("/api/settings") });

/** Mutation que mostra o erro num aviso e recarrega o painel ao terminar. */
export function useAction<TArgs, TRes = unknown>(fn: (args: TArgs) => Promise<TRes>, success?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (success) toast.success(success);
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => qc.invalidateQueries(),
  });
}

/** Tempo real: quando outro aparelho muda algo, recarrega. */
export function useRealtime() {
  const qc = useQueryClient();
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const socket = io(API_BASE || undefined, { path: "/socket.io", transports: ["websocket", "polling"] });
    const sync = async () => {
      if (outbox.pending().length) await flush().catch(() => false);
      qc.invalidateQueries();
    };
    socket.on("connect", () => {
      setOnline(true);
      void sync();
    });
    // Conexão voltou ou ainda há fila: tenta enviar de tempos em tempos.
    const onOnline = () => {
      if (socket.connected) setOnline(true);
      void sync();
    };
    // O aparelho avisa na hora que perdeu a rede (o socket pode demorar a perceber).
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if (!navigator.onLine) setOnline(false);
    const timer = setInterval(() => {
      if (outbox.pending().length) void sync();
    }, 15_000);
    socket.on("disconnect", () => setOnline(false));
    // Qualquer mudança em outro aparelho: painel, caixa, clientes e histórico recarregam.
    socket.on("board:changed", () => qc.invalidateQueries());
    socket.on("catalog:changed", () => qc.invalidateQueries({ queryKey: ["catalog"] }));
    return () => {
      socket.disconnect();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      clearInterval(timer);
    };
  }, [qc]);
  return online;
}

/** Relógio que atualiza a cada segundo, alinhado com o horário do servidor. */
export function useNow(offset = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now + offset;
}
