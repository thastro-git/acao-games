import { PAYMENT_METHODS } from "@acao/core";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, type DB, type Tx } from "../db";
import {
  cashMovements,
  cashRegisters,
  customerLedger,
  customers,
  payments,
  products,
  saleItems,
  sales,
  sessions,
  stations,
  users,
} from "../db/schema";
import { cashSummary, changeBalance, openRegister, recordPayments, zPayment } from "../finance";
import { audit, authenticate, badRequest, conflict, HttpError, notFound, parse, requireManager, zId, zMoney, zOptText } from "../http";
import { broadcast } from "../realtime";
import { moveStock } from "../stock";

const fmt = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

/** Caixa completo: totais, movimentos e cada pagamento com a origem. */
async function registerDetail(tx: Tx | DB, registerId: string, showExpected: boolean) {
  const opener = alias(users, "opener");
  const closer = alias(users, "closer");
  const [reg] = await tx
    .select({ register: cashRegisters, openedByName: opener.name, closedByName: closer.name })
    .from(cashRegisters)
    .leftJoin(opener, eq(opener.id, cashRegisters.openedBy))
    .leftJoin(closer, eq(closer.id, cashRegisters.closedBy))
    .where(eq(cashRegisters.id, registerId));
  if (!reg) throw notFound("Caixa não encontrado.");

  const [summary, movements, paymentRows] = await Promise.all([
    cashSummary(tx, registerId, reg.register.openingAmount),
    tx
      .select({ movement: cashMovements, userName: users.name })
      .from(cashMovements)
      .leftJoin(users, eq(users.id, cashMovements.createdBy))
      .where(eq(cashMovements.registerId, registerId))
      .orderBy(asc(cashMovements.createdAt)),
    tx
      .select({
        payment: payments,
        userName: users.name,
        stationName: stations.name,
        customerName: customers.name,
      })
      .from(payments)
      .leftJoin(users, eq(users.id, payments.createdBy))
      .leftJoin(sessions, eq(sessions.id, payments.sessionId))
      .leftJoin(stations, eq(stations.id, sessions.stationId))
      .leftJoin(customers, eq(customers.id, payments.customerId))
      .where(eq(payments.registerId, registerId))
      .orderBy(desc(payments.createdAt)),
  ]);

  const r = reg.register;
  const closed = r.status === "closed";
  return {
    register: {
      ...r,
      openedByName: reg.openedByName,
      closedByName: reg.closedByName,
      // Contagem às cegas: o atendente só vê o esperado depois de fechar.
      expectedCash: closed ? r.expectedCash : showExpected ? summary.expectedCash : null,
    },
    summary: { ...summary, expectedCash: closed || showExpected ? summary.expectedCash : null },
    movements: movements.map((m) => ({ ...m.movement, userName: m.userName })),
    payments: paymentRows.map((p) => ({
      ...p.payment,
      userName: p.userName,
      origin:
        p.payment.stage === "sale"
          ? "Venda balcão"
          : p.payment.stage === "account"
            ? `Conta de ${p.customerName ?? "cliente"}`
            : (p.stationName ?? "Sessão"),
      customerName: p.customerName,
    })),
  };
}

async function requireOpenRegister(tx: Tx | DB) {
  const reg = await openRegister(tx);
  if (!reg) throw conflict("O caixa está fechado.");
  return reg;
}

export async function cashRoutes(app: FastifyInstance) {
  // ───────────── Caixa ─────────────
  app.get("/api/cash/current", { preHandler: authenticate }, async (req) => {
    const reg = await openRegister(db);
    if (!reg) return { register: null };
    return registerDetail(db, reg.id, req.user.role === "manager");
  });

  app.post("/api/cash/open", { preHandler: authenticate }, async (req) => {
    const body = parse(z.object({ openingAmount: zMoney }), req.body);
    try {
      const [reg] = await db
        .insert(cashRegisters)
        .values({ openingAmount: body.openingAmount, openedBy: req.user.id })
        .returning();
      await audit(req.user.id, "cash.open", "cash_register", reg.id, body);
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("Já existe um caixa aberto.");
      throw err;
    }
    broadcast("board:changed");
    return { ok: true };
  });

  app.post("/api/cash/movements", { preHandler: authenticate }, async (req) => {
    const body = parse(
      z.object({
        id: zId,
        type: z.enum(["withdrawal", "deposit"]),
        amount: zMoney.refine((v) => v > 0, "informe o valor"),
        reason: z.string().trim().min(3, "informe o motivo").max(200),
      }),
      req.body,
    );
    await db.transaction(async (tx) => {
      const reg = await requireOpenRegister(tx);
      if (body.type === "withdrawal") {
        const s = await cashSummary(tx, reg.id, reg.openingAmount);
        if (body.amount > s.expectedCash) throw badRequest("A sangria é maior que o dinheiro no caixa.");
      }
      await tx
        .insert(cashMovements)
        .values({ ...body, registerId: reg.id, createdBy: req.user.id })
        .onConflictDoNothing();
      await audit(req.user.id, `cash.${body.type}`, "cash_register", reg.id, body, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  app.post("/api/cash/close", { preHandler: authenticate }, async (req) => {
    const body = parse(z.object({ countedCash: zMoney, notes: zOptText }), req.body);
    const id = await db.transaction(async (tx) => {
      const reg = await requireOpenRegister(tx);
      const active = await tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.status, "active"));
      const s = await cashSummary(tx, reg.id, reg.openingAmount);
      await tx
        .update(cashRegisters)
        .set({
          status: "closed",
          expectedCash: s.expectedCash,
          countedCash: body.countedCash,
          difference: body.countedCash - s.expectedCash,
          closedBy: req.user.id,
          closedAt: new Date(),
          notes: body.notes,
        })
        .where(eq(cashRegisters.id, reg.id));
      await audit(
        req.user.id,
        "cash.close",
        "cash_register",
        reg.id,
        { ...body, expected: s.expectedCash, difference: body.countedCash - s.expectedCash, activeSessions: active.length },
        tx,
      );
      return reg.id;
    });
    broadcast("board:changed");
    return registerDetail(db, id, true);
  });

  app.get("/api/cash/registers", { preHandler: requireManager }, async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(60) }), req.query);
    const opener = alias(users, "opener");
    const closer = alias(users, "closer");
    const rows = await db
      .select({ register: cashRegisters, openedByName: opener.name, closedByName: closer.name })
      .from(cashRegisters)
      .leftJoin(opener, eq(opener.id, cashRegisters.openedBy))
      .leftJoin(closer, eq(closer.id, cashRegisters.closedBy))
      .orderBy(desc(cashRegisters.openedAt))
      .limit(q.limit);
    const ids = rows.map((r) => r.register.id);
    const totals = ids.length
      ? await db
          .select({ registerId: payments.registerId, total: sql<number>`coalesce(sum(${payments.amount}), 0)::int` })
          .from(payments)
          .where(inArray(payments.registerId, ids))
          .groupBy(payments.registerId)
      : [];
    return rows.map((r) => ({
      ...r.register,
      openedByName: r.openedByName,
      closedByName: r.closedByName,
      received: Number(totals.find((t) => t.registerId === r.register.id)?.total ?? 0),
    }));
  });

  app.get("/api/cash/registers/:id", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    return registerDetail(db, id, true);
  });

  // ───────────── Venda balcão ─────────────
  app.post("/api/sales", { preHandler: authenticate }, async (req) => {
    const body = parse(
      z.object({
        id: zId,
        customerId: zId.nullish(),
        items: z
          .array(z.object({ id: zId, productId: zId, quantity: z.number().int().min(1).max(99) }))
          .min(1, "adicione pelo menos um produto"),
        discount: zMoney.default(0),
        payments: z.array(zPayment).default([]),
        notes: zOptText,
      }),
      req.body,
    );
    const [dup] = await db.select({ id: sales.id }).from(sales).where(eq(sales.id, body.id));
    if (dup) return { ok: true, id: body.id };

    await db.transaction(async (tx) => {
      const catalog = await tx
        .select()
        .from(products)
        .where(inArray(products.id, body.items.map((i) => i.productId)));
      const lines = body.items.map((i) => {
        const p = catalog.find((c) => c.id === i.productId);
        if (!p || !p.active) throw notFound("Produto não encontrado.");
        return { ...i, product: p };
      });
      const subtotal = lines.reduce((s, l) => s + l.product.price * l.quantity, 0);
      const discount = Math.min(body.discount, subtotal);
      const total = subtotal - discount;
      const paying = body.payments.reduce((s, p) => s + p.amount, 0);
      if (paying !== total) {
        throw new HttpError(422, `Os pagamentos (${fmt(paying)}) não fecham com o total (${fmt(total)}).`);
      }

      await tx.insert(sales).values({
        id: body.id,
        customerId: body.customerId ?? null,
        subtotal,
        discount,
        total,
        notes: body.notes,
        createdBy: req.user.id,
      });
      await tx.insert(saleItems).values(
        lines.map((l) => ({
          id: l.id,
          saleId: body.id,
          productId: l.product.id,
          name: l.product.name,
          unitPrice: l.product.price,
          unitCost: l.product.cost,
          quantity: l.quantity,
        })),
      );
      for (const l of lines) {
        await moveStock(tx, { productId: l.product.id, quantity: -l.quantity, type: "sale", saleId: body.id, userId: req.user.id });
      }
      await recordPayments(
        tx,
        { saleId: body.id, customerId: body.customerId ?? null, description: `Venda balcão (${lines.map((l) => `${l.quantity}× ${l.product.name}`).join(", ")})` },
        body.payments,
        "sale",
        req.user.id,
      );
      if (discount > 0) await audit(req.user.id, "sale.discount", "sale", body.id, { discount }, tx);
    });
    broadcast("board:changed");
    return { ok: true, id: body.id };
  });

  app.get("/api/sales", { preHandler: authenticate }, async (req) => {
    const q = parse(
      z.object({
        from: z.coerce.number().optional(),
        to: z.coerce.number().optional(),
        customerId: zId.optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
      }),
      req.query,
    );
    const rows = await db
      .select({ sale: sales, customerName: customers.name, userName: users.name })
      .from(sales)
      .leftJoin(customers, eq(customers.id, sales.customerId))
      .leftJoin(users, eq(users.id, sales.createdBy))
      .where(
        and(
          q.from ? gte(sales.createdAt, new Date(q.from)) : undefined,
          q.to ? lte(sales.createdAt, new Date(q.to)) : undefined,
          q.customerId ? eq(sales.customerId, q.customerId) : undefined,
        ),
      )
      .orderBy(desc(sales.createdAt))
      .limit(q.limit);
    const ids = rows.map((r) => r.sale.id);
    const [items, pays] = ids.length
      ? await Promise.all([
          db.select().from(saleItems).where(inArray(saleItems.saleId, ids)),
          db.select().from(payments).where(inArray(payments.saleId, ids)),
        ])
      : [[], []];
    return rows.map((r) => ({
      ...r.sale,
      customerName: r.customerName,
      userName: r.userName,
      items: items.filter((i) => i.saleId === r.sale.id),
      payments: pays.filter((p) => p.saleId === r.sale.id),
    }));
  });

  app.post("/api/sales/:id/cancel", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ reason: z.string().trim().min(3, "informe o motivo") }), req.body);
    await db.transaction(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, id));
      if (!sale) throw notFound("Venda não encontrada.");
      if (sale.status === "canceled") throw conflict("Venda já cancelada.");
      const items = await tx.select().from(saleItems).where(eq(saleItems.saleId, id));
      for (const it of items) {
        if (!it.productId) continue;
        await moveStock(tx, {
          productId: it.productId,
          quantity: it.quantity,
          type: "cancel",
          reason: "Venda cancelada",
          saleId: id,
          userId: req.user.id,
        });
      }
      // Estorna cada pagamento na mesma forma (dinheiro sai do caixa, conta volta para o cliente).
      const pays = await tx.select().from(payments).where(eq(payments.saleId, id));
      const { randomUUID } = await import("node:crypto");
      await recordPayments(
        tx,
        { saleId: id, customerId: sale.customerId, description: "Estorno de venda cancelada" },
        pays.map((p) => ({ id: randomUUID(), method: p.method, amount: -p.amount })),
        "sale",
        req.user.id,
      );
      await tx
        .update(sales)
        .set({ status: "canceled", canceledBy: req.user.id, canceledAt: new Date() })
        .where(eq(sales.id, id));
      await audit(req.user.id, "sale.cancel", "sale", id, { reason: body.reason, total: sale.total }, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  // ───────────── Conta do cliente ─────────────
  app.get("/api/customers/:id/ledger", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    return db
      .select({ entry: customerLedger, userName: users.name })
      .from(customerLedger)
      .leftJoin(users, eq(users.id, customerLedger.createdBy))
      .where(eq(customerLedger.customerId, id))
      .orderBy(desc(customerLedger.createdAt))
      .limit(300)
      .then((rows) => rows.map((r) => ({ ...r.entry, userName: r.userName })));
  });

  /** Cliente paga o que deve, ou deixa crédito. */
  app.post("/api/customers/:id/payments", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({
        id: zId,
        method: z.enum(["cash", "pix", "debit", "credit"]),
        amount: zMoney.refine((v) => v > 0, "informe o valor"),
      }),
      req.body,
    );
    await db.transaction(async (tx) => {
      const [c] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, id));
      if (!c) throw notFound("Cliente não encontrado.");
      const [dup] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.id, body.id));
      if (dup) return;
      await recordPayments(tx, { customerId: id, description: "Pagamento na conta" }, [body], "account", req.user.id);
      await changeBalance(tx, {
        customerId: id,
        amount: body.amount,
        type: "payment",
        description: `Pagamento (${PAYMENT_METHODS[body.method]})`,
        paymentId: body.id,
        userId: req.user.id,
      });
    });
    broadcast("catalog:changed", { entity: "customers" });
    broadcast("board:changed");
    return { ok: true };
  });

  /** Ajuste manual de saldo (gestor): perdão de dívida, correção, crédito de cortesia. */
  app.post("/api/customers/:id/adjust", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({
        amount: z.number().int().min(-100_000_00).max(100_000_00).refine((v) => v !== 0, "informe o valor"),
        reason: z.string().trim().min(3, "informe o motivo").max(200),
      }),
      req.body,
    );
    await db.transaction(async (tx) => {
      await changeBalance(tx, {
        customerId: id,
        amount: body.amount,
        type: "adjustment",
        description: `Ajuste: ${body.reason}`,
        userId: req.user.id,
      });
      await audit(req.user.id, "customer.adjust", "customer", id, body, tx);
    });
    broadcast("catalog:changed", { entity: "customers" });
    return { ok: true };
  });
}
