import { and, asc, eq, gte, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { addMonths, createBills, payBill, todayBR } from "../bills";
import { db } from "../db";
import { bills, cashMovements, cashRegisters, customers, financeCategories, suppliers } from "../db/schema";
import { audit, badRequest, conflict, notFound, parse, requireManager, zId, zMoney, zOptText } from "../http";
import { broadcast } from "../realtime";

const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data inválida");
const zMonth = z.string().regex(/^\d{4}-\d{2}$/, "mês inválido");
const TZ = "America/Sao_Paulo";
const zMethod = z.enum(["cash", "pix", "debit", "credit", "transfer", "boleto"]);

/** Primeiro e último dia de um mês "AAAA-MM". */
export function monthRange(month: string) {
  const first = `${month}-01`;
  const last = addMonths(first, 1);
  const end = new Date(`${last}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return { first, last: end.toISOString().slice(0, 10) };
}

export async function financeRoutes(app: FastifyInstance) {
  // ───────────── Contas ─────────────
  app.get("/api/bills", { preHandler: requireManager }, async (req) => {
    const q = parse(
      z.object({
        type: z.enum(["payable", "receivable"]).optional(),
        status: z.enum(["open", "paid", "canceled", "overdue"]).optional(),
        from: zDate.optional(),
        to: zDate.optional(),
      }),
      req.query,
    );
    const today = todayBR();
    const rows = await db
      .select({
        bill: bills,
        categoryName: financeCategories.name,
        supplierName: suppliers.name,
        customerName: customers.name,
      })
      .from(bills)
      .leftJoin(financeCategories, eq(financeCategories.id, bills.categoryId))
      .leftJoin(suppliers, eq(suppliers.id, bills.supplierId))
      .leftJoin(customers, eq(customers.id, bills.customerId))
      .where(
        and(
          q.type ? eq(bills.type, q.type) : undefined,
          q.status === "overdue"
            ? and(eq(bills.status, "open"), sql`${bills.dueDate} < ${today}`)
            : q.status
              ? eq(bills.status, q.status)
              : undefined,
          q.from ? gte(bills.dueDate, q.from) : undefined,
          q.to ? lte(bills.dueDate, q.to) : undefined,
        ),
      )
      .orderBy(asc(bills.dueDate), asc(bills.createdAt))
      .limit(1000);
    return rows.map((r) => ({
      ...r.bill,
      categoryName: r.categoryName,
      supplierName: r.supplierName,
      customerName: r.customerName,
      overdue: r.bill.status === "open" && r.bill.dueDate < today,
    }));
  });

  app.post("/api/bills", { preHandler: requireManager }, async (req) => {
    const body = parse(
      z.object({
        type: z.enum(["payable", "receivable"]),
        description: z.string().trim().min(2).max(200),
        categoryId: zId.nullish(),
        supplierId: zId.nullish(),
        customerId: zId.nullish(),
        amount: zMoney.refine((v) => v > 0, "informe o valor"),
        firstDueDate: zDate,
        split: z.enum(["single", "installments", "recurring"]).default("single"),
        count: z.number().int().min(1).max(120).default(1),
        notes: zOptText,
        /** Já lançar como pago. */
        paid: z.object({ paidDate: zDate, method: zMethod, fromCash: z.boolean() }).nullish(),
      }),
      req.body,
    );
    const created = await db.transaction(async (tx) => {
      const rows = await createBills(tx, { ...body, userId: req.user.id });
      if (body.paid) {
        await payBill(tx, rows[0].id, { ...body.paid, paidAmount: rows[0].amount, userId: req.user.id });
      }
      await audit(req.user.id, "bill.create", "bill", rows[0].id, { ...body, count: rows.length }, tx);
      return rows;
    });
    broadcast("board:changed");
    return { ok: true, count: created.length };
  });

  app.put("/api/bills/:id", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({
        description: z.string().trim().min(2).max(200),
        categoryId: zId.nullish(),
        supplierId: zId.nullish(),
        customerId: zId.nullish(),
        amount: zMoney.refine((v) => v > 0, "informe o valor"),
        dueDate: zDate,
        notes: zOptText,
      }),
      req.body,
    );
    const [row] = await db
      .update(bills)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(bills.id, id), eq(bills.status, "open")))
      .returning();
    if (!row) throw conflict("Só contas em aberto podem ser editadas.");
    await audit(req.user.id, "bill.update", "bill", id, body);
    return row;
  });

  app.post("/api/bills/:id/pay", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({ paidDate: zDate, paidAmount: zMoney.refine((v) => v > 0, "informe o valor"), method: zMethod, fromCash: z.boolean() }),
      req.body,
    );
    await db.transaction(async (tx) => {
      await payBill(tx, id, { ...body, userId: req.user.id });
      await audit(req.user.id, "bill.pay", "bill", id, body, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  /** Estorna a baixa (volta para "em aberto"). */
  app.post("/api/bills/:id/reopen", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    await db.transaction(async (tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, id));
      if (!bill) throw notFound("Conta não encontrada.");
      if (bill.status !== "paid") throw conflict("Esta conta não está paga.");
      if (bill.cashMovementId) {
        const [mv] = await tx
          .select({ id: cashMovements.id, status: cashRegisters.status })
          .from(cashMovements)
          .innerJoin(cashRegisters, eq(cashRegisters.id, cashMovements.registerId))
          .where(eq(cashMovements.id, bill.cashMovementId));
        if (mv?.status === "closed") {
          throw conflict("O dinheiro saiu de um caixa já fechado. Lance um suprimento manual no caixa atual, se necessário.");
        }
        if (mv) await tx.delete(cashMovements).where(eq(cashMovements.id, mv.id));
      }
      await tx
        .update(bills)
        .set({ status: "open", paidDate: null, paidAmount: null, paymentMethod: null, cashMovementId: null, paidBy: null, updatedAt: new Date() })
        .where(eq(bills.id, id));
      await audit(req.user.id, "bill.reopen", "bill", id, { amount: bill.paidAmount }, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  app.post("/api/bills/:id/cancel", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ all: z.boolean().default(false) }), req.body ?? {});
    const n = await db.transaction(async (tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, id));
      if (!bill) throw notFound("Conta não encontrada.");
      if (bill.status !== "open") throw conflict("Só contas em aberto podem ser canceladas.");
      // "all": cancela também as próximas parcelas/recorrências em aberto do mesmo grupo.
      const where =
        body.all && bill.groupId
          ? and(eq(bills.groupId, bill.groupId), eq(bills.status, "open"), gte(bills.dueDate, bill.dueDate))
          : eq(bills.id, id);
      const rows = await tx.update(bills).set({ status: "canceled", updatedAt: new Date() }).where(where).returning({ id: bills.id });
      await audit(req.user.id, "bill.cancel", "bill", id, { count: rows.length }, tx);
      return rows.length;
    });
    return { ok: true, count: n };
  });

  // ───────────── Fluxo de caixa ─────────────
  /**
   * Por dia: entradas (pagamentos recebidos fora a "conta do cliente" + contas a receber pagas)
   * e saídas (contas a pagar pagas). Inclui a previsão das contas em aberto pelo vencimento.
   */
  app.get("/api/finance/cashflow", { preHandler: requireManager }, async (req) => {
    const q = parse(z.object({ from: zDate, to: zDate }), req.query);
    if (q.from > q.to) throw badRequest("Período inválido.");

    const received = await db.execute(sql`
      select to_char((created_at at time zone ${TZ})::date, 'YYYY-MM-DD') as day, method, sum(amount)::bigint as total
      from payments
      where method <> 'account'
        and (created_at at time zone ${TZ})::date between ${q.from}::date and ${q.to}::date
      group by 1, 2
    `);
    const billRows = await db
      .select()
      .from(bills)
      .where(
        and(
          ne(bills.status, "canceled"),
          sql`(${bills.status} = 'paid' and ${bills.paidDate} between ${q.from} and ${q.to})
              or (${bills.status} = 'open' and ${bills.dueDate} between ${q.from} and ${q.to})`,
        ),
      );

    type Day = { day: string; sales: number; receivables: number; payables: number; projectedIn: number; projectedOut: number };
    const days = new Map<string, Day>();
    const get = (day: string) => {
      let d = days.get(day);
      if (!d) days.set(day, (d = { day, sales: 0, receivables: 0, payables: 0, projectedIn: 0, projectedOut: 0 }));
      return d;
    };
    const byMethod: Record<string, number> = {};
    for (const r of rowsOf<{ day: string; method: string; total: string | number }>(received)) {
      get(r.day).sales += Number(r.total);
      byMethod[r.method] = (byMethod[r.method] ?? 0) + Number(r.total);
    }
    for (const b of billRows) {
      if (b.status === "paid") {
        const d = get(b.paidDate!);
        if (b.type === "payable") d.payables += b.paidAmount ?? b.amount;
        else d.receivables += b.paidAmount ?? b.amount;
      } else {
        const d = get(b.dueDate);
        if (b.type === "payable") d.projectedOut += b.amount;
        else d.projectedIn += b.amount;
      }
    }
    const list = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
    let balance = 0;
    const withBalance = list.map((d) => {
      balance += d.sales + d.receivables - d.payables;
      return { ...d, balance };
    });
    const sum = (k: keyof Day) => list.reduce((s, d) => s + (d[k] as number), 0);
    return {
      days: withBalance,
      byMethod,
      totals: {
        sales: sum("sales"),
        receivables: sum("receivables"),
        payables: sum("payables"),
        net: sum("sales") + sum("receivables") - sum("payables"),
        projectedIn: sum("projectedIn"),
        projectedOut: sum("projectedOut"),
      },
    };
  });

  // ───────────── Resultado do mês (DRE simplificado) ─────────────
  app.get("/api/finance/result", { preHandler: requireManager }, async (req) => {
    const q = parse(z.object({ month: zMonth }), req.query);
    const { first, last } = monthRange(q.month);

    const sessionAgg = rowsOf<Record<string, string | number>>(
      await db.execute(sql`
        select coalesce(sum(time_total), 0)::bigint as time,
               coalesce(sum(addons_total), 0)::bigint as addons,
               coalesce(sum(items_total), 0)::bigint as items,
               coalesce(sum(discount), 0)::bigint as discount,
               coalesce(sum(total), 0)::bigint as total,
               count(*)::int as count
        from sessions
        where status = 'closed' and (ended_at at time zone ${TZ})::date between ${first}::date and ${last}::date
      `),
    )[0];
    const saleAgg = rowsOf<Record<string, string | number>>(
      await db.execute(sql`
        select coalesce(sum(subtotal), 0)::bigint as subtotal,
               coalesce(sum(discount), 0)::bigint as discount,
               coalesce(sum(total), 0)::bigint as total,
               count(*)::int as count
        from sales
        where status = 'closed' and (created_at at time zone ${TZ})::date between ${first}::date and ${last}::date
      `),
    )[0];
    const cogs = rowsOf<{ cost: string | number }>(
      await db.execute(sql`
        select coalesce((
          select sum(si.unit_cost * si.quantity) from session_items si
          join sessions s on s.id = si.session_id
          where s.status = 'closed' and (s.ended_at at time zone ${TZ})::date between ${first}::date and ${last}::date
        ), 0)::bigint + coalesce((
          select sum(it.unit_cost * it.quantity) from sale_items it
          join sales v on v.id = it.sale_id
          where v.status = 'closed' and (v.created_at at time zone ${TZ})::date between ${first}::date and ${last}::date
        ), 0)::bigint as cost
      `),
    )[0];

    // Despesas e outras receitas por competência (vencimento no mês).
    // Compras de mercadoria ficam de fora: entram como custo (CMV) quando vendidas.
    const billRows = await db
      .select({ type: bills.type, amount: bills.amount, categoryName: financeCategories.name })
      .from(bills)
      .leftJoin(financeCategories, eq(financeCategories.id, bills.categoryId))
      .where(and(ne(bills.status, "canceled"), isNull(bills.purchaseId), gte(bills.dueDate, first), lte(bills.dueDate, last)));
    const expenses: Record<string, number> = {};
    const otherIncome: Record<string, number> = {};
    for (const b of billRows) {
      const k = b.categoryName ?? "Sem categoria";
      if (b.type === "payable") expenses[k] = (expenses[k] ?? 0) + b.amount;
      else otherIncome[k] = (otherIncome[k] ?? 0) + b.amount;
    }
    const n = (v: unknown) => Number(v ?? 0);
    const gross = {
      time: n(sessionAgg.time),
      addons: n(sessionAgg.addons),
      consumption: n(sessionAgg.items),
      counter: n(saleAgg.subtotal),
    };
    const discounts = n(sessionAgg.discount) + n(saleAgg.discount);
    const netRevenue = n(sessionAgg.total) + n(saleAgg.total);
    const otherIncomeTotal = Object.values(otherIncome).reduce((a, b) => a + b, 0);
    const cost = n(cogs.cost);
    const expensesTotal = Object.values(expenses).reduce((a, b) => a + b, 0);
    return {
      month: q.month,
      sessions: n(sessionAgg.count),
      sales: n(saleAgg.count),
      gross,
      discounts,
      netRevenue,
      cost,
      grossProfit: netRevenue - cost,
      expenses,
      expensesTotal,
      otherIncome,
      otherIncomeTotal,
      result: netRevenue - cost - expensesTotal + otherIncomeTotal,
    };
  });

  // Resumo para o topo da tela de contas.
  app.get("/api/finance/summary", { preHandler: requireManager }, async () => {
    const today = todayBR();
    const in7 = addDays(today, 7);
    const open = await db
      .select({ type: bills.type, amount: bills.amount, dueDate: bills.dueDate })
      .from(bills)
      .where(eq(bills.status, "open"));
    const agg = (type: string, pred: (d: string) => boolean) =>
      open.filter((b) => b.type === type && pred(b.dueDate)).reduce((s, b) => s + b.amount, 0);
    const [debt] = await db
      .select({ total: sql<number>`coalesce(sum(-${customers.balance}), 0)::int` })
      .from(customers)
      .where(sql`${customers.balance} < 0`);
    return {
      payableOverdue: agg("payable", (d) => d < today),
      payableToday: agg("payable", (d) => d === today),
      payableNext7: agg("payable", (d) => d > today && d <= in7),
      payableOpen: agg("payable", () => true),
      receivableOverdue: agg("receivable", (d) => d < today),
      receivableOpen: agg("receivable", () => true),
      customersDebt: Number(debt.total),
    };
  });

  // Fornecedores com compras (para o filtro de contas).
  app.get("/api/finance/suppliers-with-bills", { preHandler: requireManager }, async () =>
    db
      .selectDistinct({ id: suppliers.id, name: suppliers.name })
      .from(suppliers)
      .innerJoin(bills, eq(bills.supplierId, suppliers.id))
      .where(isNotNull(bills.supplierId)),
  );
}

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** db.execute devolve array (postgres-js) ou { rows } (PGlite). */
export function rowsOf<T>(result: unknown): T[] {
  const r = result as { rows?: T[] };
  return (Array.isArray(result) ? result : (r.rows ?? [])) as T[];
}
