import { formatMinutes, PAYMENT_METHODS, type PaymentMethod } from "@acao/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Badge, Empty, Field, Input, Modal, Money, PageHeader, Spinner } from "../components/ui";
import { get } from "../lib/api";
import type { Session } from "../lib/types";

function dayRange(date: string) {
  const start = new Date(`${date}T00:00:00`);
  const end = new Date(start.getTime() + 24 * 3600_000 - 1);
  return { from: start.getTime(), to: end.getTime() };
}

const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local

export function HistoryPage() {
  const [date, setDate] = useState(today());
  const [viewing, setViewing] = useState<Session | null>(null);
  const { from, to } = dayRange(date);
  const { data: sessions, isLoading } = useQuery({
    queryKey: ["history", date],
    queryFn: () => get<Session[]>(`/api/sessions?from=${from}&to=${to}&limit=500`),
  });

  const summary = useMemo(() => {
    const closed = (sessions ?? []).filter((s) => s.status === "closed");
    const byMethod: Partial<Record<PaymentMethod, number>> = {};
    for (const s of closed) for (const p of s.payments) byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amount;
    return {
      count: closed.length,
      total: closed.reduce((a, s) => a + s.total, 0),
      time: closed.reduce((a, s) => a + s.timeTotal + s.addonsTotal, 0),
      items: closed.reduce((a, s) => a + s.itemsTotal, 0),
      discount: closed.reduce((a, s) => a + s.discount, 0),
      byMethod,
    };
  }, [sessions]);

  return (
    <div>
      <PageHeader
        title="Histórico"
        actions={
          <Field label="Dia">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card label="Sessões fechadas" value={summary.count} />
        <Card label="Faturado" value={<Money value={summary.total} />} />
        <Card label="Tempo + adicionais" value={<Money value={summary.time} />} />
        <Card label="Consumo" value={<Money value={summary.items} />} />
        <Card label="Descontos" value={<Money value={summary.discount} />} />
      </div>
      {Object.keys(summary.byMethod).length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {(Object.entries(summary.byMethod) as [PaymentMethod, number][]).map(([m, v]) => (
            <Badge key={m} color={m === "account" ? "amber" : "slate"}>
              {PAYMENT_METHODS[m]}: <Money value={v} />
            </Badge>
          ))}
        </div>
      )}

      {isLoading ? (
        <Spinner />
      ) : !sessions?.length ? (
        <Empty>Nenhuma sessão neste dia.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-panel text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Horário</th>
                <th className="px-4 py-3 font-medium">TV</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Jogo</th>
                <th className="px-4 py-3 font-medium">Tempo</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sessions.map((s) => (
                <tr key={s.id} onClick={() => setViewing(s)} className="cursor-pointer hover:bg-panel-2">
                  <td className="px-4 py-3 tabular">
                    {time(s.startedAt)}–{s.endedAt ? time(s.endedAt) : "…"}
                  </td>
                  <td className="px-4 py-3">
                    {s.stationName} <span className="text-muted">{s.consoleName}</span>
                  </td>
                  <td className="px-4 py-3">{s.customerName ?? (s.nickname ? `"${s.nickname}"` : <span className="text-muted">Indefinido</span>)}</td>
                  <td className="px-4 py-3 text-muted">{s.gameName ?? "—"}</td>
                  <td className="px-4 py-3">
                    {s.status === "active" ? (
                      <Badge color="blue">em andamento</Badge>
                    ) : s.status === "canceled" ? (
                      <Badge color="red">cancelada</Badge>
                    ) : (
                      formatMinutes(s.billedMinutes ?? 0)
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Money value={s.total} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {viewing && <SessionDetail session={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function Card({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}

function SessionDetail({ session: s, onClose }: { session: Session; onClose: () => void }) {
  const line = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between py-1">
      <span className="text-muted">{label}</span>
      <span>{value}</span>
    </div>
  );
  return (
    <Modal open onClose={onClose} title={`${s.stationName} · ${new Date(s.startedAt).toLocaleDateString("pt-BR")}`}>
      <div className="grid gap-4 text-sm">
        <div>
          {line("Cliente", s.customerName ?? s.nickname ?? "Indefinido")}
          {line("Jogo", s.gameName ?? "—")}
          {line("Controles", s.controllers)}
          {line("Modo", s.mode === "fixed" ? `Definido (${formatMinutes(s.plannedMinutes ?? 0)})` : "Tempo livre")}
          {line("Horário", `${time(s.startedAt)} – ${s.endedAt ? time(s.endedAt) : "…"}`)}
          {s.billedMinutes != null && line("Tempo cobrado", formatMinutes(s.billedMinutes))}
          {s.toleranceApplied > 0 && line("Tolerância aplicada", `${s.toleranceApplied} min`)}
          {s.mode === "fixed" && s.status === "closed" && line("Extra cobrado", s.chargeExtra ? "Sim" : "Não")}
          {line("Aberto por", s.openedByName ?? "—")}
        </div>
        {s.items.length > 0 && (
          <div>
            <h4 className="mb-1 font-semibold">Consumo</h4>
            {s.items.map((i) => line(`${i.quantity}× ${i.name}`, <Money value={i.unitPrice * i.quantity} />))}
          </div>
        )}
        {s.addons.length > 0 && (
          <div>
            <h4 className="mb-1 font-semibold">Adicionais</h4>
            {s.addons.map((a) => line(`${a.quantity}× ${a.name}`, <Money value={a.total} />))}
          </div>
        )}
        <div className="border-t border-line pt-2">
          {line("Tempo", <Money value={s.timeTotal} />)}
          {line("Adicionais", <Money value={s.addonsTotal} />)}
          {line("Consumo", <Money value={s.itemsTotal} />)}
          {s.discount > 0 && line("Desconto", <Money value={-s.discount} />)}
          {line("Total", <Money value={s.total} className="font-semibold" />)}
        </div>
        {s.payments.length > 0 && (
          <div>
            <h4 className="mb-1 font-semibold">Pagamentos</h4>
            {s.payments.map((p) => line(`${PAYMENT_METHODS[p.method]} (${p.stage === "prepay" ? "antecipado" : "fechamento"})`, <Money value={p.amount} />))}
          </div>
        )}
      </div>
    </Modal>
  );
}
