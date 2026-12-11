import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./ui";

/**
 * Gráficos leves em SVG (sem biblioteca). Cores categóricas validadas para o fundo escuro
 * (#131722): azul e laranja passam nos testes de daltonismo e contraste.
 */
export const SERIES = ["#338ced", "#e76624"] as const;
const GRID = "#262c3d";
const AXIS_TEXT = "#8a93a8";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Barra com cantos de 4px só na ponta (o lado da base fica reto). */
function barPath(x: number, y0: number, y1: number, w: number, roundEnd: boolean) {
  const top = Math.min(y0, y1);
  const h = Math.abs(y1 - y0);
  if (h <= 0 || w <= 0) return "";
  const r = roundEnd ? Math.min(4, w / 2, h) : 0;
  const up = y1 < y0; // cresce para cima (valor positivo)
  if (!r) return `M${x},${top}h${w}v${h}h${-w}z`;
  if (up)
    return `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${top + h}z`;
  return `M${x},${top}V${top + h - r}Q${x},${top + h} ${x + r},${top + h}H${x + w - r}Q${x + w},${top + h} ${x + w},${top + h - r}V${top}z`;
}

function niceStep(max: number, ticks = 4) {
  if (max <= 0) return 1;
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

export interface BarDatum {
  label: string;
  /** Um valor por série (negativo desenha para baixo). */
  values: number[];
  /** Título do tooltip (padrão: label). */
  title?: string;
}

/**
 * Barras verticais, empilhadas quando há mais de uma série.
 * Passe o mouse (ou toque) numa coluna para ver os valores.
 */
export function BarChart({
  data,
  series,
  format,
  axisFormat,
  height = 220,
  labelEvery,
  footer,
}: {
  data: BarDatum[];
  series: { name: string; color: string }[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  height?: number;
  /** Mostra 1 rótulo do eixo X a cada N colunas (padrão: automático). */
  labelEvery?: number;
  footer?: (d: BarDatum) => ReactNode;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = 68;
  const padR = 8;
  const padT = 8;
  const padB = 24;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;

  const pos = data.map((d) => d.values.reduce((s, v) => s + Math.max(0, v), 0));
  const neg = data.map((d) => d.values.reduce((s, v) => s + Math.min(0, v), 0));
  const maxV = Math.max(0, ...pos);
  const minV = Math.min(0, ...neg);
  const step = niceStep(Math.max(maxV, -minV, 1));
  const top = Math.ceil(maxV / step) * step || (minV < 0 ? 0 : step);
  const bottom = Math.floor(minV / step) * step;
  const y = (v: number) => padT + ((top - v) / (top - bottom || 1)) * plotH;
  const ticks: number[] = [];
  for (let t = bottom; t <= top + step / 2; t += step) ticks.push(Math.round(t * 100) / 100);

  const band = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(36, band * 0.7));
  const every = labelEvery ?? Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 44))));
  const fmtAxis = axisFormat ?? format;
  const h = hover !== null ? data[hover] : null;

  return (
    <div ref={ref} className="relative w-full select-none" onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={series.map((s) => s.name).join(" e ")}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT} className="tabular">
                {fmtAxis(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = padL + i * band + (band - barW) / 2;
            let up = 0;
            let down = 0;
            const lastUp = d.values.reduce((acc, v, k) => (v > 0 ? k : acc), -1);
            const lastDown = d.values.reduce((acc, v, k) => (v < 0 ? k : acc), -1);
            return (
              <g key={d.label + i} opacity={hover === null || hover === i ? 1 : 0.45}>
                {d.values.map((v, k) => {
                  if (!v) return null;
                  const from = v > 0 ? up : down;
                  const to = from + v;
                  if (v > 0) up = to;
                  else down = to;
                  // 2px de espaço entre segmentos empilhados.
                  const gap = (v > 0 ? from > 0 : from < 0) ? 2 : 0;
                  const y0 = y(from) + (v > 0 ? -gap : gap);
                  return <path key={k} d={barPath(x, y0, y(to), barW, k === (v > 0 ? lastUp : lastDown))} fill={series[k]?.color} />;
                })}
              </g>
            );
          })}
          {data.map((d, i) =>
            i % every === 0 ? (
              <text key={"l" + i} x={padL + i * band + band / 2} y={height - 6} textAnchor="middle" fontSize={11} fill={AXIS_TEXT}>
                {d.label}
              </text>
            ) : null,
          )}
          {/* Áreas de toque maiores que as barras */}
          {data.map((_, i) => (
            <rect
              key={"h" + i}
              x={padL + i * band}
              y={padT}
              width={band}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onTouchStart={() => setHover(i)}
            />
          ))}
        </svg>
      )}
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 min-w-36 rounded-lg border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl"
          style={{
            left: Math.min(Math.max(0, padL + hover * band + band / 2 - 72), Math.max(0, width - 160)),
          }}
        >
          <div className="mb-1 font-semibold text-slate-100">{h.title ?? h.label}</div>
          {series.map((s, k) => (
            <div key={s.name} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
                {s.name}
              </span>
              <span className="tabular text-slate-100">{format(h.values[k] ?? 0)}</span>
            </div>
          ))}
          {footer?.(h)}
        </div>
      )}
    </div>
  );
}

export function Legend({ series }: { series: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {series.map((s) => (
        <span key={s.name} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

/** Lista com barras horizontais (ranking). Valor sempre escrito ao lado. */
export function HBars({
  rows,
  format,
  color = SERIES[0],
  empty = "Sem dados no período.",
}: {
  rows: { label: ReactNode; value: number; sub?: ReactNode; key?: string }[];
  format: (v: number) => string;
  color?: string;
  empty?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <ul className="grid gap-2.5">
      {rows.map((r, i) => (
        <li key={r.key ?? i} className="group" title={typeof r.label === "string" ? `${r.label}: ${format(r.value)}` : undefined}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate">{r.label}</span>
            <span className="shrink-0 tabular text-slate-200">
              {format(r.value)}
              {r.sub && <span className="ml-1.5 text-xs text-muted">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-panel-2">
            <div
              className={cn("h-2 rounded-full transition-[width] group-hover:brightness-125")}
              style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / max) * 100)}%`, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Mostra o gráfico ou a tabela com os mesmos números. */
export function ChartOrTable({ chart, table }: { chart: ReactNode; table: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={() => setAsTable((v) => !v)} className="cursor-pointer text-xs text-brand-2 hover:underline">
          {asTable ? "Ver gráfico" : "Ver tabela"}
        </button>
      </div>
      {asTable ? <div className="max-h-80 overflow-y-auto">{table}</div> : chart}
    </div>
  );
}

/** "R$ 1,2 mil" para o eixo. */
export function compactMoney(cents: number) {
  const v = cents / 100;
  if (Math.abs(v) >= 1000) return `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}
