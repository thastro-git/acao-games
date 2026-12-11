/**
 * Modo offline: operações do balcão feitas sem conexão entram numa fila no aparelho,
 * o painel já mostra o resultado e, quando a conexão volta, a fila é enviada em ordem.
 * Todas usam ids gerados no aparelho, então reenviar não duplica nada no servidor.
 * Depois de enviadas, saem do aparelho.
 */
import type { Addon, Board, Customer, Game, Product, Session } from "./types";

export interface QueuedOp {
  id: string;
  method: string;
  path: string;
  body: Record<string, unknown>;
  /** Quando foi feita no aparelho. */
  at: number;
  label: string;
  error?: string;
}

const KEY = "acao.outbox";
const FAILED_KEY = "acao.outbox.failed";

/** Operações que podem ser feitas sem conexão (todas idempotentes). */
const QUEUEABLE: [string, RegExp, (b: Record<string, unknown>) => string][] = [
  ["POST", /^\/api\/sessions$/, () => "Liberar TV"],
  ["POST", /^\/api\/sessions\/[\w-]+\/items$/, () => "Lançar consumo"],
  ["POST", /^\/api\/sessions\/[\w-]+\/addons$/, () => "Adicional"],
  ["POST", /^\/api\/sessions\/[\w-]+\/extend$/, (b) => `Aumentar ${b.minutes} min`],
  ["POST", /^\/api\/sessions\/[\w-]+\/payments$/, () => "Pagamento"],
  ["POST", /^\/api\/sessions\/[\w-]+\/close$/, () => "Fechar conta"],
  ["POST", /^\/api\/sessions\/[\w-]+\/cancel$/, () => "Cancelar sessão"],
  ["POST", /^\/api\/sessions\/[\w-]+\/transfer$/, () => "Trocar de TV"],
  ["PATCH", /^\/api\/sessions\/[\w-]+$/, () => "Editar sessão"],
  ["POST", /^\/api\/sales$/, () => "Venda balcão"],
];

export function queueLabel(method: string, path: string, body: Record<string, unknown>): string | null {
  const hit = QUEUEABLE.find(([m, re]) => m === method && re.test(path));
  return hit ? hit[2](body) : null;
}

function read(key: string): QueuedOp[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
}

let pending = read(KEY);
let failed = read(FAILED_KEY);
const listeners = new Set<() => void>();
let version = 0;

function save() {
  localStorage.setItem(KEY, JSON.stringify(pending));
  localStorage.setItem(FAILED_KEY, JSON.stringify(failed));
  version++;
  listeners.forEach((l) => l());
}

export const outbox = {
  pending: () => pending,
  failed: () => failed,
  version: () => version,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  add(op: QueuedOp) {
    const body = { ...op.body };
    // Guarda o horário real da operação (o servidor aceita até 24h para trás).
    if (op.path === "/api/sessions" && body.startedAt === undefined) body.startedAt = op.at;
    if (/\/close$/.test(op.path) && body.endedAt === undefined) body.endedAt = op.at;
    if (/\/addons$/.test(op.path) && body.at === undefined) body.at = op.at;
    pending = [...pending, { ...op, body }];
    save();
  },
  remove(id: string) {
    pending = pending.filter((o) => o.id !== id);
    save();
  },
  fail(id: string, error: string) {
    const op = pending.find((o) => o.id === id);
    pending = pending.filter((o) => o.id !== id);
    if (op) failed = [...failed, { ...op, error }];
    save();
  },
  discardFailed(id?: string) {
    failed = id ? failed.filter((o) => o.id !== id) : [];
    save();
  },
  retryFailed(id: string) {
    const op = failed.find((o) => o.id === id);
    failed = failed.filter((o) => o.id !== id);
    if (op) pending = [...pending, { ...op, error: undefined }];
    save();
  },
};

/** Envia a fila em ordem. Para no primeiro erro de conexão; erro do servidor vai para "falhas". */
let flushing: Promise<boolean> | null = null;
export function flushOutbox(send: (op: QueuedOp) => Promise<void>): Promise<boolean> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = false;
    try {
      while (pending.length) {
        const op = pending[0];
        try {
          await send(op);
          outbox.remove(op.id);
          sent = true;
        } catch (e) {
          const status = (e as { status?: number }).status ?? 0;
          // 0 = sem conexão, 5xx = servidor reiniciando: tenta de novo depois.
          if (status === 0 || status >= 500 || status === 401) break;
          outbox.fail(op.id, (e as Error).message);
        }
      }
    } finally {
      flushing = null;
    }
    return sent;
  })();
  return flushing;
}

// ───────────── Painel otimista ─────────────

export interface Lookups {
  products: Product[];
  addons: Addon[];
  games: Game[];
  customers: Customer[];
  userName?: string;
}

const sessionIdOf = (path: string) => path.split("/")[3];

/** Aplica a fila sobre o painel que veio do servidor (ou do cache), para o atendente ver na hora. */
export function applyOutbox(board: Board, ops: QueuedOp[], lk: Lookups): Board {
  if (!ops.length) return board;
  const stations = board.stations.map((s) => ({ ...s, session: s.session ? { ...s.session } : null }));
  const find = (sid: string) => stations.find((s) => s.session?.id === sid);

  for (const op of ops) {
    const b = op.body as Record<string, any>;
    const when = new Date(op.at).toISOString();
    if (op.path === "/api/sessions") {
      const st = stations.find((s) => s.id === b.stationId);
      if (!st || st.session || stations.some((s) => s.session?.id === b.id)) continue;
      const customer = lk.customers.find((c) => c.id === b.customerId);
      const game = lk.games.find((g) => g.id === b.gameId);
      const payments = (b.payments ?? []).map((p: any) => ({ ...p, stage: "prepay", createdAt: when }));
      st.session = {
        id: b.id,
        stationId: st.id,
        stationName: st.name,
        stationNumber: st.number,
        consoleName: st.consoleType.name,
        customerId: b.customerId ?? null,
        customerName: customer?.name ?? null,
        customerIsChild: customer?.isChild ?? null,
        customerBalance: customer?.balance ?? null,
        nickname: b.nickname ?? null,
        gameId: b.gameId ?? null,
        gameName: game?.name ?? null,
        controllers: b.controllers,
        mode: b.mode,
        plannedMinutes: b.plannedMinutes ?? null,
        price30: st.consoleType.price30,
        priceHour: st.consoleType.priceHour,
        startedAt: new Date(b.startedAt ?? op.at).toISOString(),
        endedAt: null,
        status: "active",
        chargeExtra: false,
        toleranceApplied: 0,
        billedMinutes: null,
        timeTotal: 0,
        addonsTotal: 0,
        itemsTotal: 0,
        discount: 0,
        total: 0,
        paid: payments.reduce((s: number, p: any) => s + p.amount, 0),
        notes: b.notes ?? null,
        openedByName: lk.userName ?? null,
        addons: (b.addons ?? []).map((a: any) => addonLine(a, lk, 0)),
        items: [],
        payments,
      } as Session;
      continue;
    }

    const sid = sessionIdOf(op.path);
    const st = find(sid);
    if (!st?.session) continue;
    const s = st.session;
    if (op.method === "PATCH") {
      const customer = b.customerId !== undefined ? lk.customers.find((c) => c.id === b.customerId) : undefined;
      const game = b.gameId !== undefined ? lk.games.find((g) => g.id === b.gameId) : undefined;
      Object.assign(s, b, {
        ...(b.customerId !== undefined && { customerName: customer?.name ?? null, customerIsChild: customer?.isChild ?? null }),
        ...(b.gameId !== undefined && { gameName: game?.name ?? null }),
      });
    } else if (op.path.endsWith("/items")) {
      const p = lk.products.find((x) => x.id === b.productId);
      if (!s.items.some((i) => i.id === b.id))
        s.items = [...s.items, { id: b.id, productId: b.productId, name: p?.name ?? "Produto", unitPrice: p?.price ?? 0, quantity: b.quantity, createdAt: when }];
    } else if (op.path.endsWith("/addons")) {
      if (!s.addons.some((a) => a.id === b.id)) {
        const after = Math.max(0, Math.floor((op.at - new Date(s.startedAt).getTime()) / 60_000));
        s.addons = [...s.addons, addonLine(b, lk, after)];
      }
    } else if (op.path.endsWith("/extend")) {
      s.plannedMinutes = (s.plannedMinutes ?? 0) + b.minutes;
      s.payments = [...s.payments, ...(b.payments ?? []).map((p: any) => ({ ...p, stage: "prepay", createdAt: when }))];
    } else if (op.path.endsWith("/payments")) {
      s.payments = [...s.payments, ...(b.payments ?? []).map((p: any) => ({ ...p, stage: "prepay", createdAt: when }))];
    } else if (op.path.endsWith("/close") || op.path.endsWith("/cancel")) {
      st.session = null;
      continue;
    } else if (op.path.endsWith("/transfer")) {
      const to = stations.find((x) => x.id === b.stationId);
      if (to && !to.session) {
        to.session = { ...s, stationId: to.id, stationName: to.name, stationNumber: to.number };
        st.session = null;
        continue;
      }
    }
    s.paid = s.payments.reduce((sum, p) => sum + p.amount, 0);
  }
  return { ...board, stations };
}

function addonLine(a: any, lk: Lookups, addedAfterMinutes: number) {
  const ad = lk.addons.find((x) => x.id === a.addonId);
  return {
    id: a.id,
    addonId: a.addonId,
    name: ad?.name ?? "Adicional",
    chargeType: ad?.chargeType ?? "fixed",
    unitPrice: ad?.price ?? 0,
    quantity: a.quantity,
    proportional: a.proportional,
    addedAfterMinutes,
    total: 0,
  };
}
