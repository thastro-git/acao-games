import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db";
import { badRequest, parse, requireManager } from "../http";
import { rowsOf } from "./finance";

const TZ = "America/Sao_Paulo";
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data inválida");

type Row = Record<string, string | number | null>;
const num = (v: unknown) => Number(v ?? 0);

export async function reportRoutes(app: FastifyInstance) {
  /** Tudo o que o dashboard mostra, para um período (datas no fuso de Brasília). */
  app.get("/api/reports/dashboard", { preHandler: requireManager }, async (req) => {
    const q = parse(z.object({ from: zDate, to: zDate }), req.query);
    if (q.from > q.to) throw badRequest("Período inválido.");

    // Sessões fechadas no período (pela data de saída).
    const S = sql`
      select s.*, st.name as station_name, ct.name as console_name, g.name as game_name, c.name as customer_name,
             greatest(1, extract(epoch from (s.ended_at - s.started_at)) / 60)::int as played,
             (s.ended_at at time zone ${TZ})::date as day,
             extract(hour from s.started_at at time zone ${TZ})::int as hour,
             extract(isodow from s.started_at at time zone ${TZ})::int as dow
      from sessions s
      join stations st on st.id = s.station_id
      join console_types ct on ct.id = st.console_type_id
      left join games g on g.id = s.game_id
      left join customers c on c.id = s.customer_id
      where s.status = 'closed' and (s.ended_at at time zone ${TZ})::date between ${q.from}::date and ${q.to}::date
    `;
    const V = sql`
      select v.*, (v.created_at at time zone ${TZ})::date as day
      from sales v
      where v.status = 'closed' and (v.created_at at time zone ${TZ})::date between ${q.from}::date and ${q.to}::date
    `;
    const run = async (query: ReturnType<typeof sql>) => rowsOf<Row>(await db.execute(query));

    const [kpiRows, saleKpiRows, daily, byConsole, byStation, byHour, byWeekday, games, products, customers, modes, methods, newCustomers] =
      await Promise.all([
        run(sql`with s as (${S}) select
            count(*)::int as sessions,
            coalesce(sum(total), 0)::bigint as total,
            coalesce(sum(time_total + addons_total), 0)::bigint as time,
            coalesce(sum(items_total), 0)::bigint as items,
            coalesce(sum(discount), 0)::bigint as discount,
            coalesce(sum(played), 0)::bigint as played,
            coalesce(sum(billed_minutes), 0)::bigint as billed,
            count(distinct customer_id)::int as customers,
            coalesce(avg(controllers), 0)::float as controllers
          from s`),
        run(sql`with v as (${V}) select count(*)::int as sales, coalesce(sum(total), 0)::bigint as total, coalesce(sum(discount), 0)::bigint as discount from v`),
        run(sql`with s as (${S}), v as (${V}),
            d as (select generate_series(${q.from}::date, ${q.to}::date, interval '1 day')::date as day)
          select to_char(d.day, 'YYYY-MM-DD') as day,
            coalesce((select sum(total) from s where s.day = d.day), 0)::bigint as sessions,
            coalesce((select sum(total) from v where v.day = d.day), 0)::bigint as counter,
            coalesce((select count(*) from s where s.day = d.day), 0)::int as count
          from d order by d.day`),
        run(sql`with s as (${S}) select console_name as name, count(*)::int as sessions,
            coalesce(sum(played), 0)::bigint as minutes, coalesce(sum(time_total + addons_total), 0)::bigint as revenue
          from s group by 1 order by revenue desc`),
        run(sql`with s as (${S}) select station_name as name, count(*)::int as sessions,
            coalesce(sum(played), 0)::bigint as minutes, coalesce(sum(total), 0)::bigint as revenue
          from s group by 1 order by 1`),
        run(sql`with s as (${S}) select hour, count(*)::int as sessions, coalesce(sum(total), 0)::bigint as revenue from s group by 1 order by 1`),
        run(sql`with s as (${S}) select dow, count(*)::int as sessions, coalesce(sum(total), 0)::bigint as revenue from s group by 1 order by 1`),
        run(sql`with s as (${S}) select coalesce(game_name, 'Não informado') as name, count(*)::int as sessions,
            coalesce(sum(played), 0)::bigint as minutes
          from s group by 1 order by sessions desc, minutes desc limit 10`),
        run(sql`with s as (${S}), v as (${V}), items as (
            select si.name, si.quantity, si.unit_price, si.unit_cost from session_items si join s on s.id = si.session_id
            union all
            select it.name, it.quantity, it.unit_price, it.unit_cost from sale_items it join v on v.id = it.sale_id
          )
          select name, sum(quantity)::int as quantity, sum(quantity * unit_price)::bigint as revenue,
                 sum(quantity * unit_cost)::bigint as cost
          from items group by 1 order by revenue desc limit 10`),
        run(sql`with s as (${S}) select customer_name as name, count(*)::int as visits,
            coalesce(sum(total), 0)::bigint as total, coalesce(sum(played), 0)::bigint as minutes
          from s where customer_id is not null group by customer_id, customer_name order by total desc limit 10`),
        run(sql`with s as (${S}) select mode, count(*)::int as sessions,
            count(*) filter (where mode = 'fixed' and charge_extra)::int as extra_charged,
            count(*) filter (where mode = 'fixed' and not charge_extra and played > planned_minutes)::int as extra_waived,
            count(*) filter (where tolerance_applied > 0)::int as tolerance
          from s group by 1`),
        run(sql`select method, sum(amount)::bigint as total from payments
          where method <> 'account' and (created_at at time zone ${TZ})::date between ${q.from}::date and ${q.to}::date
          group by 1 order by total desc`),
        run(sql`select count(*)::int as n from customers
          where (created_at at time zone ${TZ})::date between ${q.from}::date and ${q.to}::date`),
      ]);

    const k = kpiRows[0] ?? {};
    const v = saleKpiRows[0] ?? {};
    const sessions = num(k.sessions);
    const revenue = num(k.total) + num(v.total);
    const productList = products.map((p) => ({
      name: String(p.name),
      quantity: num(p.quantity),
      revenue: num(p.revenue),
      cost: num(p.cost),
      margin: num(p.revenue) - num(p.cost),
    }));
    return {
      period: q,
      kpis: {
        revenue,
        sessionsRevenue: num(k.total),
        counterRevenue: num(v.total),
        timeRevenue: num(k.time),
        consumptionRevenue: num(k.items) + num(v.total),
        discounts: num(k.discount) + num(v.discount),
        sessions,
        counterSales: num(v.sales),
        avgTicket: sessions ? Math.round(num(k.total) / sessions) : 0,
        minutesPlayed: num(k.played),
        avgMinutes: sessions ? Math.round(num(k.played) / sessions) : 0,
        uniqueCustomers: num(k.customers),
        newCustomers: num(newCustomers[0]?.n),
        avgControllers: Math.round(num(k.controllers) * 10) / 10,
        productMargin: productList.reduce((s, p) => s + p.margin, 0),
      },
      daily: daily.map((d) => ({ day: String(d.day), sessions: num(d.sessions), counter: num(d.counter), count: num(d.count) })),
      byConsole: byConsole.map((r) => ({ name: String(r.name), sessions: num(r.sessions), minutes: num(r.minutes), revenue: num(r.revenue) })),
      byStation: byStation.map((r) => ({ name: String(r.name), sessions: num(r.sessions), minutes: num(r.minutes), revenue: num(r.revenue) })),
      byHour: Array.from({ length: 24 }, (_, h) => {
        const r = byHour.find((x) => num(x.hour) === h);
        return { hour: h, sessions: num(r?.sessions), revenue: num(r?.revenue) };
      }),
      byWeekday: Array.from({ length: 7 }, (_, i) => {
        const r = byWeekday.find((x) => num(x.dow) === i + 1);
        return { dow: i + 1, sessions: num(r?.sessions), revenue: num(r?.revenue) };
      }),
      topGames: games.map((g) => ({ name: String(g.name), sessions: num(g.sessions), minutes: num(g.minutes) })),
      topProducts: productList,
      topCustomers: customers.map((c) => ({ name: String(c.name), visits: num(c.visits), total: num(c.total), minutes: num(c.minutes) })),
      modes: modes.map((m) => ({
        mode: String(m.mode),
        sessions: num(m.sessions),
        extraCharged: num(m.extra_charged),
        extraWaived: num(m.extra_waived),
        tolerance: num(m.tolerance),
      })),
      paymentMethods: methods.map((m) => ({ method: String(m.method), total: num(m.total) })),
    };
  });
}
