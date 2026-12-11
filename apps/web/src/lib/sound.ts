/**
 * Sons de alerta gerados na hora (sem arquivos de áudio).
 *  - "warning": dois bipes suaves (faltam 2 min)
 *  - "end":     três bipes (acabou o tempo)
 *  - "extra":   sirene subindo e descendo, bem diferente dos outros (a cada 15 min de extra)
 */
import type { AlertKind } from "@acao/core";

let ctx: AudioContext | null = null;

/** O navegador só libera áudio depois de um toque/clique do usuário. */
export function unlockAudio() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

function tone(freq: number, start: number, duration: number, type: OscillatorType = "sine", gain = 0.25) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
  g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
  osc.connect(g).connect(ctx.destination);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + duration + 0.05);
}

function siren(start: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  const t = ctx.currentTime + start;
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(500, t);
  osc.frequency.linearRampToValueAtTime(1100, t + 0.45);
  osc.frequency.linearRampToValueAtTime(500, t + 0.9);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.18, t + 0.05);
  g.gain.setValueAtTime(0.18, t + 0.85);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 1);
}

export function playAlert(kind: AlertKind) {
  unlockAudio();
  if (kind === "warning") {
    tone(880, 0, 0.18);
    tone(880, 0.3, 0.18);
  } else if (kind === "end") {
    tone(988, 0, 0.2, "triangle", 0.3);
    tone(988, 0.3, 0.2, "triangle", 0.3);
    tone(1319, 0.6, 0.45, "triangle", 0.3);
  } else {
    siren(0);
    siren(1);
  }
}
