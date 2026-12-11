import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";

let io: Server | null = null;

/**
 * Tempo real: avisa todos os aparelhos que algo mudou para eles recarregarem.
 * Só sinais, sem dados, então não precisa de autenticação no socket.
 */
export function attachRealtime(server: HttpServer) {
  io = new Server(server, { path: "/socket.io", cors: { origin: true } });
}

export function broadcast(event: "board:changed" | "catalog:changed", data?: unknown) {
  io?.emit(event, data ?? {});
}
