import { dueAlerts, formatMinutes } from "@acao/core";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useBoard } from "../lib/queries";
import { isNative, scheduleBoardAlerts } from "../lib/native";
import { playAlert } from "../lib/sound";

const FIRED_KEY = "acao.firedAlerts";
/** Alerta que já passou há mais que isso ao abrir o app é marcado sem tocar. */
const STALE_MS = 90_000;

function loadFired(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/**
 * Confere os tempos de todas as TVs a cada segundo e dispara:
 * aviso 2 min antes, aviso no fim e, a cada 15 min de extra, um alerta com som diferente.
 */
export function AlertWatcher() {
  const { data: board } = useBoard();
  const fired = useRef<Record<string, number>>(loadFired());

  useEffect(() => {
    if (!board) return;
    // No app Android os avisos também são agendados no sistema (tocam com o app em segundo plano).
    void scheduleBoardAlerts(board);
    const offset = board.clockOffset ?? 0;
    const cfg = {
      warnBeforeMinutes: board.settings.warnBeforeMinutes,
      extraEveryMinutes: board.settings.extraAlertEveryMinutes,
    };

    const check = () => {
      const now = Date.now() + offset;
      let changed = false;
      for (const st of board.stations) {
        const s = st.session;
        if (!s) continue;
        const alerts = dueAlerts(
          { id: s.id, mode: s.mode, startedAt: new Date(s.startedAt).getTime(), plannedMinutes: s.plannedMinutes },
          now,
          cfg,
        );
        for (const a of alerts) {
          if (fired.current[a.key]) continue;
          fired.current[a.key] = now;
          changed = true;
          if (now - a.at > STALE_MS) continue;

          const who = s.customerName ?? s.nickname ?? "";
          const title = `${st.name}${who ? ` · ${who}` : ""}`;
          // No app o som vem da notificação nativa (sirene no tempo extra).
          if (!isNative) playAlert(a.kind);
          if (a.kind === "warning") {
            toast.warning(`${title}: faltam ${cfg.warnBeforeMinutes} minutos`, { duration: 15_000 });
          } else if (a.kind === "end") {
            toast.error(`${title}: tempo esgotado!`, { duration: 30_000 });
          } else {
            toast.error(`${title}: ${formatMinutes(a.extraMinutes ?? 0)} de TEMPO EXTRA`, {
              duration: 60_000,
              className: "!bg-fuchsia-950 !border-fuchsia-500",
            });
          }
          if (!isNative) notify(title, a.kind === "extra" ? `${formatMinutes(a.extraMinutes ?? 0)} de tempo extra` : a.kind === "end" ? "Tempo esgotado" : `Faltam ${cfg.warnBeforeMinutes} min`);
        }
      }
      if (changed) {
        // Mantém só as últimas 24h.
        const cutoff = now - 24 * 3600_000;
        for (const [k, t] of Object.entries(fired.current)) if (t < cutoff) delete fired.current[k];
        localStorage.setItem(FIRED_KEY, JSON.stringify(fired.current));
      }
    };

    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [board]);

  return null;
}

function notify(title: string, body: string) {
  if (!("Notification" in window) || Notification.permission !== "granted" || document.hasFocus()) return;
  try {
    new Notification(title, { body, icon: "/favicon.svg", tag: title });
  } catch {
    /* alguns navegadores móveis exigem service worker */
  }
}
