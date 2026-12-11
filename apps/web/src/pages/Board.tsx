import { computeBill, elapsedMinutes, formatClock, formatMinutes, sessionState, type StationState } from "@acao/core";
import { Baby, Gamepad2, Lock, Play, ShoppingCart, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button, cn, Money, Spinner } from "../components/ui";
import { useBoard, useCash, useNow } from "../lib/queries";
import type { BoardStation } from "../lib/types";
import { OpenSessionModal } from "./OpenSessionModal";
import { SaleModal } from "./SaleModal";
import { SessionPanel } from "./SessionPanel";

const stateStyle: Record<StationState, string> = {
  free: "border-line bg-panel hover:border-emerald-500/60",
  running: "border-sky-500/50 bg-sky-500/5",
  ending: "border-amber-400 bg-amber-500/10 pulse-warn",
  overtime: "border-red-500 bg-red-500/10 pulse-over",
};

const stateLabel: Record<StationState, string> = {
  free: "Livre",
  running: "Em uso",
  ending: "Acabando",
  overtime: "Tempo extra",
};

export function BoardPage() {
  const { data: board, isLoading } = useBoard();
  const now = useNow(board?.clockOffset);
  const [opening, setOpening] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [selling, setSelling] = useState(false);
  const { data: cash } = useCash();

  if (isLoading || !board) return <Spinner />;

  const cfg = { warnBeforeMinutes: board.settings.warnBeforeMinutes, extraEveryMinutes: board.settings.extraAlertEveryMinutes };
  const busy = board.stations.filter((s) => s.session).length;
  const openingStation = board.stations.find((s) => s.id === opening) ?? null;
  const viewingStation = board.stations.find((s) => s.id === viewing) ?? null;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Painel</h1>
          <p className="text-muted">
            {busy} de {board.stations.length} TVs em uso
          </p>
        </div>
        <Button variant="secondary" onClick={() => setSelling(true)}>
          <ShoppingCart className="size-4" /> Venda balcão
        </Button>
      </div>
      {cash && !cash.register && (
        <Link
          to="/caixa"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-amber-200 hover:bg-amber-500/15"
        >
          <span className="flex items-center gap-2">
            <Lock className="size-4" /> Caixa fechado: só dá para receber pagamentos depois de abrir.
          </span>
          <span className="font-semibold">Abrir caixa →</span>
        </Link>
      )}
      <div className="mb-4 flex flex-wrap gap-3 text-xs text-muted">
        {(Object.keys(stateLabel) as StationState[]).map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={cn("size-3 rounded-full border-2", stateStyle[k].split(" ")[0])} />
            {stateLabel[k]}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-6">
        {board.stations.map((st) => (
          <StationCard
            key={st.id}
            station={st}
            now={now}
            state={sessionState(st.session ? { ...st.session, startedAt: new Date(st.session.startedAt).getTime() } : null, now, cfg)}
            onClick={() => (st.session ? setViewing(st.id) : setOpening(st.id))}
          />
        ))}
      </div>

      <OpenSessionModal station={openingStation} onClose={() => setOpening(null)} />
      {selling && <SaleModal onClose={() => setSelling(false)} />}
      {viewingStation?.session && <SessionPanel station={viewingStation} board={board} now={now} onClose={() => setViewing(null)} />}
    </div>
  );
}

function StationCard({ station, now, state, onClick }: { station: BoardStation; now: number; state: StationState; onClick: () => void }) {
  const s = station.session;
  const isPS5 = station.consoleType.name.toUpperCase().includes("5");

  if (!s) {
    return (
      <button
        onClick={onClick}
        className={cn("group flex min-h-40 flex-col justify-between rounded-2xl border-2 p-4 text-left transition", stateStyle.free)}
      >
        <Header name={station.name} console={station.consoleType.name} isPS5={isPS5} />
        <div className="flex items-center gap-2 text-emerald-400">
          <Play className="size-5" />
          <span className="font-semibold">Livre: liberar</span>
        </div>
      </button>
    );
  }

  const started = new Date(s.startedAt).getTime();
  const endAt = s.plannedMinutes ? started + s.plannedMinutes * 60_000 : null;
  const partial = computeBill({
    mode: s.mode,
    elapsedMinutes: elapsedMinutes(started, now),
    plannedMinutes: s.plannedMinutes,
    price30: s.price30,
    priceHour: s.priceHour,
    addons: s.addons,
    items: s.items,
    paid: s.payments.reduce((sum, p) => sum + p.amount, 0),
  });

  return (
    <button onClick={onClick} className={cn("flex min-h-40 flex-col gap-2 rounded-2xl border-2 p-4 text-left transition", stateStyle[state])}>
      <Header name={station.name} console={station.consoleType.name} isPS5={isPS5} />
      <div
        className={cn(
          "tabular text-3xl font-bold leading-none",
          state === "overtime" && "text-red-400",
          state === "ending" && "text-amber-300",
        )}
      >
        {state === "overtime" && "+"}
        {endAt ? formatClock(Math.abs(endAt - now)) : formatClock(now - started)}
      </div>
      <div className="text-xs text-muted">
        {s.mode === "fixed" ? (state === "overtime" ? "extra além de " : "restante de ") + formatMinutes(s.plannedMinutes ?? 0) : "tempo livre"}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1 truncate text-sm font-medium">
            {s.customerIsChild && <Baby className="size-3.5 shrink-0 text-amber-300" />}
            <span className="truncate">{s.customerName ?? s.nickname ?? "Indefinido"}</span>
          </div>
          <div className="flex items-center gap-2 truncate text-xs text-muted">
            {s.gameName && <span className="truncate">{s.gameName}</span>}
            <span className="flex shrink-0 items-center gap-0.5">
              <Users className="size-3" />
              {s.controllers}
            </span>
          </div>
        </div>
        <Money value={partial.due} className="shrink-0 text-sm font-semibold" />
      </div>
    </button>
  );
}

function Header({ name, console: c, isPS5 }: { name: string; console: string; isPS5: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-lg font-bold">{name}</span>
      <span className={cn("flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold", isPS5 ? "bg-white/10 text-white" : "bg-blue-500/20 text-blue-300")}>
        <Gamepad2 className="size-3.5" />
        {c}
      </span>
    </div>
  );
}
