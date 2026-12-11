const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 1250 → "R$ 12,50" */
export function formatMoney(cents: number): string {
  return brl.format(cents / 100);
}

/** "12,50" | "12.50" | "12" → 1250. Retorna null se inválido. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[^\d,.-]/g, "");
  if (!clean) return null;
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

/** 73 → "1h13", 20 → "20min" */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}min`;
  return `${h}h${String(r).padStart(2, "0")}`;
}

/** Cronômetro "01:13:05" a partir de milissegundos. */
export function formatClock(ms: number): string {
  const negative = ms < 0;
  const total = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const txt = [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
  return negative ? `-${txt}` : txt;
}
