import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { toast } from "sonner";
import { get } from "./api";
import type { Addon, Board, CashDetail, ConsoleType, Customer, Game, Product, Settings, Station } from "./types";

export const keys = {
  board: ["board"] as const,
  catalog: (name: string) => ["catalog", name] as const,
};

export function useBoard() {
  return useQuery({
    queryKey: keys.board,
    queryFn: () => get<Board>("/api/board"),
    refetchInterval: 30_000,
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
    const socket = io({ path: "/socket.io", transports: ["websocket", "polling"] });
    socket.on("connect", () => {
      setOnline(true);
      qc.invalidateQueries();
    });
    socket.on("disconnect", () => setOnline(false));
    // Qualquer mudança em outro aparelho: painel, caixa, clientes e histórico recarregam.
    socket.on("board:changed", () => qc.invalidateQueries());
    socket.on("catalog:changed", () => qc.invalidateQueries({ queryKey: ["catalog"] }));
    return () => {
      socket.disconnect();
    };
  }, [qc]);
  return online;
}

/** Relógio que atualiza a cada segundo, alinhado com o horário do servidor. */
export function useNow(serverTime?: number) {
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (serverTime) setOffset(serverTime - Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverTime]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now + offset;
}
