/**
 * Recursos do app Android (Capacitor). No navegador tudo aqui vira "não faz nada".
 */
import { Capacitor } from "@capacitor/core";
import { dueAlerts } from "@acao/core";
import { API_BASE } from "./api";
import type { Board } from "./types";

export const isNative = Capacitor.isNativePlatform();

const CH_ALERT = "alertas";
const CH_EXTRA = "tempo-extra";

let ready: Promise<boolean> | null = null;

/** Pede permissão e cria os canais (o de tempo extra toca a sirene). */
export function setupNotifications(): Promise<boolean> {
  if (!isNative) return Promise.resolve(false);
  ready ??= (async () => {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") perm = await LocalNotifications.requestPermissions();
    if (perm.display !== "granted") return false;
    await LocalNotifications.createChannel({ id: CH_ALERT, name: "Fim do tempo", importance: 5, vibration: true, visibility: 1 });
    await LocalNotifications.createChannel({
      id: CH_EXTRA,
      name: "Tempo extra",
      description: "A cada 15 min de tempo extra",
      importance: 5,
      sound: "sirene.wav",
      vibration: true,
      visibility: 1,
    });
    return true;
  })().catch(() => false);
  return ready;
}

/** Número estável (int32) para o id da notificação. */
function idOf(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

let lastSignature = "";

/**
 * Agenda no Android os avisos de todas as TVs com tempo definido
 * (2 min antes, no fim e a cada N min de extra, pelas próximas 3 horas).
 * Agendados pelo sistema: tocam mesmo com o app em segundo plano.
 */
export async function scheduleBoardAlerts(board: Board) {
  if (!isNative) return;
  const offset = board.clockOffset ?? 0;
  const cfg = { warnBeforeMinutes: board.settings.warnBeforeMinutes, extraEveryMinutes: board.settings.extraAlertEveryMinutes };
  const sessions = board.stations.filter((s) => s.session?.mode === "fixed" && s.session.plannedMinutes);
  const signature = JSON.stringify([cfg, offset > 60_000 ? Math.round(offset / 60_000) : 0, sessions.map((s) => [s.id, s.session!.id, s.session!.startedAt, s.session!.plannedMinutes])]);
  if (signature === lastSignature) return;
  if (!(await setupNotifications())) return;
  lastSignature = signature;

  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });

  const now = Date.now();
  const horizon = now + offset + 3 * 3600_000;
  const list = [];
  for (const st of sessions) {
    const s = st.session!;
    const who = s.customerName ?? s.nickname ?? "";
    const title = `${st.name}${who ? ` · ${who}` : ""}`;
    // Todos os alertas até o horizonte; os que já passaram ficam com o AlertWatcher.
    for (const a of dueAlerts({ id: s.id, mode: s.mode, startedAt: new Date(s.startedAt).getTime(), plannedMinutes: s.plannedMinutes }, horizon, cfg)) {
      const at = a.at - offset; // horário do aparelho
      if (at <= now + 1000) continue;
      list.push({
        id: idOf(a.key),
        title,
        body: a.kind === "warning" ? `Faltam ${cfg.warnBeforeMinutes} minutos` : a.kind === "end" ? "Tempo esgotado!" : `${a.extraMinutes} min de TEMPO EXTRA`,
        channelId: a.kind === "extra" ? CH_EXTRA : CH_ALERT,
        schedule: { at: new Date(at), allowWhileIdle: true },
      });
    }
  }
  if (list.length) await LocalNotifications.schedule({ notifications: list.slice(0, 60) });
}

export interface AppRelease {
  versionCode: number;
  versionName: string;
  url: string;
  notes?: string;
}

/** Nova versão do app publicada no site? */
export async function checkForUpdate(): Promise<AppRelease | null> {
  if (!isNative) return null;
  try {
    const { App } = await import("@capacitor/app");
    const info = await App.getInfo();
    const res = await fetch(`${API_BASE}/api/app/version`);
    if (!res.ok) return null;
    const rel = (await res.json()) as AppRelease | null;
    return rel && rel.versionCode > Number(info.build) ? rel : null;
  } catch {
    return null;
  }
}

export async function currentVersion(): Promise<string | null> {
  if (!isNative) return null;
  const { App } = await import("@capacitor/app");
  const info = await App.getInfo();
  return `${info.version} (${info.build})`;
}

export async function openExternal(url: string) {
  if (isNative) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
  } else window.open(url, "_blank");
}
