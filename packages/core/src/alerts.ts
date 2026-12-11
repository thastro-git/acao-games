/**
 * Alertas de tempo de uma sessão de tempo definido.
 *  - "warning": X minutos antes de acabar (padrão 2)
 *  - "end":     na hora em que acaba
 *  - "extra":   a cada N minutos de tempo extra (padrão 15) — som diferente
 */

export type AlertKind = "warning" | "end" | "extra";

export interface DueAlert {
  /** Chave única para não repetir o mesmo alerta. */
  key: string;
  kind: AlertKind;
  /** Momento do alerta (ms). */
  at: number;
  /** Para "extra": minutos de extra acumulados. */
  extraMinutes?: number;
}

export interface AlertConfig {
  warnBeforeMinutes: number;
  extraEveryMinutes: number;
}

export const DEFAULT_ALERTS: AlertConfig = { warnBeforeMinutes: 2, extraEveryMinutes: 15 };

/** Todos os alertas cujo horário já chegou (até `now`). */
export function dueAlerts(
  session: { id: string; mode: string; startedAt: number; plannedMinutes: number | null },
  now: number,
  cfg: AlertConfig = DEFAULT_ALERTS,
): DueAlert[] {
  if (session.mode !== "fixed" || !session.plannedMinutes) return [];
  const endAt = session.startedAt + session.plannedMinutes * 60_000;
  // A chave inclui o fim previsto: se o tempo for aumentado, os alertas voltam a valer.
  const base = `${session.id}:${endAt}`;
  const out: DueAlert[] = [];

  if (session.plannedMinutes > cfg.warnBeforeMinutes) {
    const at = endAt - cfg.warnBeforeMinutes * 60_000;
    if (now >= at) out.push({ key: `${base}:warning`, kind: "warning", at });
  }
  if (now >= endAt) out.push({ key: `${base}:end`, kind: "end", at: endAt });

  if (cfg.extraEveryMinutes > 0 && now >= endAt) {
    const blocks = Math.floor((now - endAt) / (cfg.extraEveryMinutes * 60_000));
    for (let i = 1; i <= blocks; i++) {
      const extraMinutes = i * cfg.extraEveryMinutes;
      out.push({ key: `${base}:extra:${i}`, kind: "extra", at: endAt + extraMinutes * 60_000, extraMinutes });
    }
  }
  return out;
}

/** Estado visual de uma estação. */
export type StationState = "free" | "running" | "ending" | "overtime";

export function sessionState(
  session: { mode: string; startedAt: number; plannedMinutes: number | null } | null,
  now: number,
  cfg: AlertConfig = DEFAULT_ALERTS,
): StationState {
  if (!session) return "free";
  if (session.mode !== "fixed" || !session.plannedMinutes) return "running";
  const endAt = session.startedAt + session.plannedMinutes * 60_000;
  if (now >= endAt) return "overtime";
  if (now >= endAt - cfg.warnBeforeMinutes * 60_000) return "ending";
  return "running";
}
