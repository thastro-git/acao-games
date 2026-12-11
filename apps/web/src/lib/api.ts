import { flushOutbox, outbox, queueLabel } from "./offline";

const TOKEN_KEY = "acao.token";

/** No app Android as telas vêm embutidas; a API fica no site. No navegador é o próprio site. */
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? "";

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set token(v: string | null) {
    if (v) localStorage.setItem(TOKEN_KEY, v);
    else localStorage.removeItem(TOKEN_KEY);
  },
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

/** Resposta de uma operação guardada na fila offline. */
export interface Queued {
  queued: true;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(auth.token ? { authorization: `Bearer ${auth.token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Sem conexão com o servidor.");
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== "/api/auth/login") onUnauthorized?.();
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Erro ${res.status}`);
  return data as T;
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const label = method !== "GET" ? queueLabel(method, path, (body ?? {}) as Record<string, unknown>) : null;
  if (!label) return send<T>(method, path, body);
  const enqueue = () => {
    outbox.add({ id: uuid(), method, path, body: (body ?? {}) as Record<string, unknown>, at: Date.now(), label });
    return { queued: true } as T;
  };
  // Se já há fila, entra atrás dela para manter a ordem.
  if (outbox.pending().length) {
    const r = enqueue();
    void flush();
    return r;
  }
  try {
    return await send<T>(method, path, body);
  } catch (e) {
    if ((e as ApiError).status === 0) return enqueue();
    throw e;
  }
}

/** Envia o que ficou na fila offline. */
export function flush() {
  return flushOutbox((op) => send(op.method, op.path, op.body));
}

export const get = <T>(path: string) => api<T>("GET", path);
export const post = <T>(path: string, body?: unknown) => api<T>("POST", path, body ?? {});
export const put = <T>(path: string, body: unknown) => api<T>("PUT", path, body);
export const patch = <T>(path: string, body: unknown) => api<T>("PATCH", path, body);
export const del = <T>(path: string) => api<T>("DELETE", path);

/** UUID também fora de HTTPS (crypto.randomUUID exige contexto seguro). */
export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto && window.isSecureContext) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
