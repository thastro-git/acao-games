import { useQuery } from "@tanstack/react-query";
import { formatMinutes, formatMoney } from "@acao/core";
import { Download, Printer } from "lucide-react";
import { useState, type ReactNode } from "react";
import { BarChart, ChartOrTable, HBars, Legend, SERIES, compactMoney } from "../../components/charts";
import { Button, Card, Choice, Input, PageHeader, Spinner, Stat, cn } from "../../components/ui";
import { get } from "../../lib/api";
import { WEEKDAYS, addDays, csvMoney, downloadCsv, fmtDate, monthEnd, monthStart, todayBR } from "../../lib/dates";
import { METHOD_LABEL } from "../../lib/labels";
import type { Dashboard } from "../../lib/types";

type Preset = "today" | "yesterday" | "7d" | "30d" | "month" | "lastMonth" | "custom";

function rangeOf(p: Preset, custom: { from: string; to: string }) {
  const t = todayBR();
  switch (p) {
    case "today":
      return { from: t, to: t };
    case "yesterday":
      return { from: addDays(t, -1), to: addDays(t, -1) };
    case "7d":
      return { from: addDays(t, -6), to: t };
    case "30d":
      return { from: addDays(t, -29), to: t };
    case "month":
      return { from: monthStart(t), to: t };
    case "lastMonth": {
      const last = addDays(monthStart(t), -1);
      return { from: monthStart(last), to: monthEnd(last) };
    }
    default:
      return custom;
  }
}

const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : "—");

export function DashboardPage() {
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState({ from: monthStart(todayBR()), to: todayBR() });
  const { from, to } = rangeOf(preset, custom);
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["dashboard", from, to],
    queryFn: () => get<Dashboard>(`/api/reports/dashboard?from=${from}&to=${to}`),
    enabled: from <= to,
    placeholderData: (prev) => prev,
  });

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={from === to ? fmtDate(from) : `${fmtDate(from)} a ${fmtDate(to)}`}
        actions={
          data && (
            <>
              <Button variant="secondary" onClick={() => exportCsv(data)}>
                <Download className="size-4" /> CSV
              </Button>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="size-4" /> Imprimir / PDF
              </Button>
            </>
          )
        }
      />
      <div className="no-print mb-5 flex flex-wrap items-center gap-3">
        <Choice
          value={preset}
          onChange={setPreset}
          options={[
            { value: "today", label: "Hoje" },
            { value: "yesterday", label: "Ontem" },
            { value: "7d", label: "7 dias" },
            { value: "30d", label: "30 dias" },
            { value: "month", label: "Este mês" },
            { value: "lastMonth", label: "Mês passado" },
            { value: "custom", label: "Escolher datas" },
          ]}
        />
        {preset === "custom" && (
          <div className="flex items-center gap-2">
            <Input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="w-40" aria-label="De" />
            <span className="text-muted">a</span>
            <Input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="w-40" aria-label="Até" />
          </div>
        )}
        {isFetching && <span className="text-sm text-muted">atualizando…</span>}
      </div>

      {isLoading || !data ? <Spinner /> : <DashboardBody d={data} />}
    </div>
  );
}

function DashboardBody({ d }: { d: Dashboard }) {
  const k = d.kpis;
  const revenueSeries = [
    { name: "Sessões nas TVs", color: SERIES[0] },
    { name: "Balcão", color: SERIES[1] },
  ];
  const single = [{ name: "Sessões", color: SERIES[0] }];
  const busiestHour = d.byHour.reduce((a, b) => (b.sessions > a.sessions ? b : a), d.byHour[0]);
  const fixed = d.modes.find((m) => m.mode === "fixed");
  const free = d.modes.find((m) => m.mode === "open");
  const tolerance = d.modes.reduce((s, m) => s + m.tolerance, 0);
  const firstHour = d.byHour.findIndex((h) => h.sessions > 0);
  const lastHour = 23 - [...d.byHour].reverse().findIndex((h) => h.sessions > 0);
  const hours = firstHour >= 0 ? d.byHour.slice(Math.max(0, firstHour - 1), Math.min(24, lastHour + 2)) : d.byHour.slice(9, 24);

  return (
    <div className="grid gap-4">
      {/* Números principais */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Faturamento" value={formatMoney(k.revenue)} hint={`TVs ${formatMoney(k.sessionsRevenue)} · balcão ${formatMoney(k.counterRevenue)}`} />
        <Stat label="Sessões" value={k.sessions} hint={`Ticket médio ${formatMoney(k.avgTicket)}`} />
        <Stat label="Tempo jogado" value={formatMinutes(k.minutesPlayed)} hint={`Média de ${formatMinutes(k.avgMinutes)} por sessão`} />
        <Stat label="Clientes identificados" value={k.uniqueCustomers} hint={`${k.newCustomers} novo(s) cadastro(s) no período`} />
        <Stat label="Tempo + adicionais" value={formatMoney(k.timeRevenue)} hint={pct(k.timeRevenue, k.revenue) + " do faturamento"} />
        <Stat label="Consumo (TVs + balcão)" value={formatMoney(k.consumptionRevenue)} hint={`Lucro dos produtos ${formatMoney(k.productMargin)}`} />
        <Stat label="Vendas no balcão" value={k.counterSales} />
        <Stat label="Descontos dados" value={formatMoney(k.discounts)} hint={`Média de ${k.avgControllers.toLocaleString("pt-BR")} controle(s) por sessão`} />
      </div>

      <Card title="Faturamento por dia" actions={<Legend series={revenueSeries} />}>
        <ChartOrTable
          chart={
            <BarChart
              data={d.daily.map((x) => ({ label: fmtDate(x.day, true), title: `${fmtDate(x.day)} · ${x.count} sessão(ões)`, values: [x.sessions, x.counter] }))}
              series={revenueSeries}
              format={formatMoney}
              axisFormat={compactMoney}
              footer={(b) => (
                <div className="mt-1 flex justify-between gap-3 border-t border-line pt-1">
                  <span className="text-muted">Total</span>
                  <span className="tabular text-slate-100">{formatMoney(b.values[0] + b.values[1])}</span>
                </div>
              )}
            />
          }
          table={
            <SimpleTable
              head={["Dia", "Sessões", "TVs", "Balcão", "Total"]}
              rows={d.daily.map((x) => [fmtDate(x.day), x.count, formatMoney(x.sessions), formatMoney(x.counter), formatMoney(x.sessions + x.counter)])}
            />
          }
        />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Movimento por hora (início das sessões)">
          <ChartOrTable
            chart={
              <BarChart
                data={hours.map((h) => ({ label: `${h.hour}h`, title: `${h.hour}h às ${h.hour + 1}h`, values: [h.sessions] }))}
                series={single}
                format={(v) => `${v}`}
                height={200}
                footer={(b) => {
                  const h = d.byHour[Number(b.label.replace("h", ""))];
                  return <div className="mt-1 text-muted">Faturou {formatMoney(h?.revenue ?? 0)}</div>;
                }}
              />
            }
            table={<SimpleTable head={["Hora", "Sessões", "Faturamento"]} rows={d.byHour.filter((h) => h.sessions).map((h) => [`${h.hour}h`, h.sessions, formatMoney(h.revenue)])} />}
          />
          {busiestHour?.sessions > 0 && (
            <p className="mt-2 text-sm text-muted">
              Horário mais movimentado: <strong className="text-slate-200">{busiestHour.hour}h</strong> ({busiestHour.sessions} sessões)
            </p>
          )}
        </Card>
        <Card title="Movimento por dia da semana">
          <ChartOrTable
            chart={
              <BarChart
                data={d.byWeekday.map((w) => ({ label: WEEKDAYS[w.dow - 1], values: [w.sessions] }))}
                series={single}
                format={(v) => `${v}`}
                height={200}
                footer={(b) => {
                  const w = d.byWeekday[WEEKDAYS.indexOf(b.label)];
                  return <div className="mt-1 text-muted">Faturou {formatMoney(w?.revenue ?? 0)}</div>;
                }}
              />
            }
            table={<SimpleTable head={["Dia", "Sessões", "Faturamento"]} rows={d.byWeekday.map((w) => [WEEKDAYS[w.dow - 1], w.sessions, formatMoney(w.revenue)])} />}
          />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Por console (tempo + adicionais)">
          <HBars
            rows={d.byConsole.map((c) => ({ key: c.name, label: c.name, value: c.revenue, sub: `${c.sessions} sessões · ${formatMinutes(c.minutes)}` }))}
            format={formatMoney}
          />
        </Card>
        <Card title="Jogos mais jogados">
          <HBars rows={d.topGames.map((g) => ({ key: g.name, label: g.name, value: g.sessions, sub: formatMinutes(g.minutes) }))} format={(v) => `${v} sessões`} />
        </Card>
        <Card title="Formas de pagamento recebidas">
          <HBars rows={d.paymentMethods.map((m) => ({ key: m.method, label: METHOD_LABEL[m.method] ?? m.method, value: m.total }))} format={formatMoney} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Uso das TVs">
          <HBars
            rows={d.byStation.map((s) => ({ key: s.name, label: s.name, value: s.minutes, sub: `${s.sessions} sessões · ${formatMoney(s.revenue)}` }))}
            format={formatMinutes}
            empty="Nenhuma sessão no período."
          />
        </Card>
        <div className="grid content-start gap-4">
          <Card title="Tempo livre × tempo definido">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Info label="Tempo livre" value={free?.sessions ?? 0} />
              <Info label="Tempo definido" value={fixed?.sessions ?? 0} />
              <Info label="Extra cobrado" value={fixed?.extraCharged ?? 0} hint="sessões com tempo definido" />
              <Info label="Extra perdoado" value={fixed?.extraWaived ?? 0} hint="passou do tempo e não cobrou" warn={(fixed?.extraWaived ?? 0) > 0} />
              <Info label="Tolerância concedida" value={tolerance} hint="sessões" />
            </dl>
          </Card>
          <Card title="Melhores clientes">
            {d.topCustomers.length ? (
              <SimpleTable
                head={["Cliente", "Visitas", "Tempo", "Gasto"]}
                rows={d.topCustomers.map((c) => [c.name, c.visits, formatMinutes(c.minutes), formatMoney(c.total)])}
              />
            ) : (
              <p className="text-sm text-muted">Nenhum cliente identificado no período.</p>
            )}
          </Card>
        </div>
      </div>

      <Card title="Produtos mais vendidos">
        {d.topProducts.length ? (
          <SimpleTable
            head={["Produto", "Qtd.", "Faturamento", "Custo", "Lucro", "Margem"]}
            rows={d.topProducts.map((p) => [p.name, p.quantity, formatMoney(p.revenue), formatMoney(p.cost), formatMoney(p.margin), pct(p.margin, p.revenue)])}
          />
        ) : (
          <p className="text-sm text-muted">Nenhum produto vendido no período.</p>
        )}
      </Card>
    </div>
  );
}

function Info({ label, value, hint, warn }: { label: string; value: ReactNode; hint?: string; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-panel-2 p-3">
      <dt className="text-muted">{label}</dt>
      <dd className={cn("text-xl font-bold tabular", warn && "text-amber-300")}>{value}</dd>
      {hint && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  );
}

function SimpleTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={cn("py-1.5 pr-3 font-medium", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={cn("py-1.5 pr-3", j > 0 && "text-right tabular")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function exportCsv(d: Dashboard) {
  const k = d.kpis;
  const blank: string[] = [];
  downloadCsv(`dashboard-${d.period.from}-a-${d.period.to}.csv`, [
    ["Período", `${fmtDate(d.period.from)} a ${fmtDate(d.period.to)}`],
    blank,
    ["Indicador", "Valor"],
    ["Faturamento", csvMoney(k.revenue)],
    ["Faturamento TVs", csvMoney(k.sessionsRevenue)],
    ["Faturamento balcão", csvMoney(k.counterRevenue)],
    ["Tempo + adicionais", csvMoney(k.timeRevenue)],
    ["Consumo", csvMoney(k.consumptionRevenue)],
    ["Descontos", csvMoney(k.discounts)],
    ["Sessões", k.sessions],
    ["Vendas no balcão", k.counterSales],
    ["Ticket médio", csvMoney(k.avgTicket)],
    ["Minutos jogados", k.minutesPlayed],
    ["Clientes identificados", k.uniqueCustomers],
    ["Novos clientes", k.newCustomers],
    ["Lucro dos produtos", csvMoney(k.productMargin)],
    blank,
    ["Dia", "Sessões", "TVs", "Balcão"],
    ...d.daily.map((x) => [fmtDate(x.day), x.count, csvMoney(x.sessions), csvMoney(x.counter)]),
    blank,
    ["Console", "Sessões", "Minutos", "Faturamento"],
    ...d.byConsole.map((c) => [c.name, c.sessions, c.minutes, csvMoney(c.revenue)]),
    blank,
    ["TV", "Sessões", "Minutos", "Faturamento"],
    ...d.byStation.map((c) => [c.name, c.sessions, c.minutes, csvMoney(c.revenue)]),
    blank,
    ["Jogo", "Sessões", "Minutos"],
    ...d.topGames.map((g) => [g.name, g.sessions, g.minutes]),
    blank,
    ["Produto", "Quantidade", "Faturamento", "Custo", "Lucro"],
    ...d.topProducts.map((p) => [p.name, p.quantity, csvMoney(p.revenue), csvMoney(p.cost), csvMoney(p.margin)]),
    blank,
    ["Cliente", "Visitas", "Minutos", "Gasto"],
    ...d.topCustomers.map((c) => [c.name, c.visits, c.minutes, csvMoney(c.total)]),
    blank,
    ["Forma de pagamento", "Total"],
    ...d.paymentMethods.map((m) => [METHOD_LABEL[m.method] ?? m.method, csvMoney(m.total)]),
  ]);
}
