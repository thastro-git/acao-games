import { addonCharge, computeBill, elapsedMinutes, type SessionBill } from "@acao/core";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, type Tx } from "../db";
import {
  addons,
  consoleTypes,
  customers,
  games,
  payments,
  products,
  sessionAddons,
  sessionItems,
  sessions,
  settings,
  stations,
  users,
} from "../db/schema";
import { audit, authenticate, badRequest, conflict, HttpError, notFound, parse, zId, zMoney, zOptText } from "../http";
import { broadcast } from "../realtime";

type Session = typeof sessions.$inferSelect;

const zPayment = z.object({
  id: zId,
  method: z.enum(["cash", "pix", "debit", "credit", "account"]),
  /** Negativo = devolução. */
  amount: z.number().int().min(-100_000_00).max(100_000_00),
});
type PaymentInput = z.infer<typeof zPayment>;

/** Até onde aceitamos horário vindo do aparelho (para o modo offline). */
const MAX_CLOCK_SKEW_MS = 2 * 60_000;

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

async function getSettings(tx: Tx | typeof db = db) {
  const [row] = await tx.select().from(settings).where(eq(settings.id, 1));
  return row;
}

async function getSession(tx: Tx | typeof db, id: string): Promise<Session> {
  const [row] = await tx.select().from(sessions).where(eq(sessions.id, id));
  if (!row) throw notFound("Sessão não encontrada.");
  return row;
}

async function getActiveSession(tx: Tx | typeof db, id: string): Promise<Session> {
  const s = await getSession(tx, id);
  if (s.status !== "active") throw conflict("Esta sessão já foi encerrada.");
  return s;
}

/** Sessões com nomes, adicionais, consumo e pagamentos. */
async function loadDetails(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      session: sessions,
      stationName: stations.name,
      stationNumber: stations.number,
      consoleName: consoleTypes.name,
      customerName: customers.name,
      customerIsChild: customers.isChild,
      customerBalance: customers.balance,
      gameName: games.name,
      openedByName: users.name,
    })
    .from(sessions)
    .innerJoin(stations, eq(stations.id, sessions.stationId))
    .innerJoin(consoleTypes, eq(consoleTypes.id, stations.consoleTypeId))
    .leftJoin(customers, eq(customers.id, sessions.customerId))
    .leftJoin(games, eq(games.id, sessions.gameId))
    .leftJoin(users, eq(users.id, sessions.openedBy))
    .where(inArray(sessions.id, ids));

  const [addonRows, itemRows, paymentRows] = await Promise.all([
    db.select().from(sessionAddons).where(inArray(sessionAddons.sessionId, ids)).orderBy(asc(sessionAddons.createdAt)),
    db.select().from(sessionItems).where(inArray(sessionItems.sessionId, ids)).orderBy(asc(sessionItems.createdAt)),
    db.select().from(payments).where(inArray(payments.sessionId, ids)).orderBy(asc(payments.createdAt)),
  ]);

  return rows.map((r) => ({
    ...r.session,
    stationName: r.stationName,
    stationNumber: r.stationNumber,
    consoleName: r.consoleName,
    customerName: r.customerName,
    customerIsChild: r.customerIsChild,
    customerBalance: r.customerBalance,
    gameName: r.gameName,
    openedByName: r.openedByName,
    addons: addonRows.filter((a) => a.sessionId === r.session.id),
    items: itemRows.filter((i) => i.sessionId === r.session.id),
    payments: paymentRows.filter((p) => p.sessionId === r.session.id),
  }));
}

async function sumPaid(tx: Tx, sessionId: string): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${payments.amount}), 0)::int` })
    .from(payments)
    .where(eq(payments.sessionId, sessionId));
  return row.total;
}

/** Grava pagamentos; "conta do cliente" mexe no saldo dele. */
async function recordPayments(
  tx: Tx,
  session: Session,
  list: PaymentInput[],
  stage: "prepay" | "close",
  userId: string,
) {
  for (const p of list) {
    if (p.amount === 0) continue;
    if (p.method === "account") {
      if (!session.customerId) throw badRequest("Para lançar na conta, selecione um cliente cadastrado.");
      await tx
        .update(customers)
        .set({ balance: sql`${customers.balance} - ${p.amount}`, updatedAt: new Date() })
        .where(eq(customers.id, session.customerId));
    }
    await tx
      .insert(payments)
      .values({
        id: p.id,
        sessionId: session.id,
        customerId: session.customerId,
        method: p.method,
        amount: p.amount,
        stage,
        createdBy: userId,
      })
      .onConflictDoNothing(); // mesmo id reenviado (sincronização offline) não duplica
  }
}

async function billFor(
  tx: Tx,
  s: Session,
  opts: { endedAt: Date; chargeExtra: boolean; applyTolerance: boolean; discount: number },
): Promise<SessionBill> {
  const [cfg, addonRows, itemRows, paid] = await Promise.all([
    getSettings(tx),
    tx.select().from(sessionAddons).where(eq(sessionAddons.sessionId, s.id)),
    tx.select().from(sessionItems).where(eq(sessionItems.sessionId, s.id)),
    sumPaid(tx, s.id),
  ]);
  return computeBill({
    mode: s.mode,
    elapsedMinutes: elapsedMinutes(s.startedAt, opts.endedAt),
    plannedMinutes: s.plannedMinutes,
    chargeExtra: opts.chargeExtra,
    applyTolerance: opts.applyTolerance,
    toleranceMinutes: cfg.toleranceMinutes,
    price30: s.price30,
    priceHour: s.priceHour,
    addons: addonRows,
    items: itemRows,
    discount: opts.discount,
    paid,
  });
}

function clientTime(ms: number | undefined, label: string): Date {
  if (ms === undefined) return new Date();
  const now = Date.now();
  if (ms > now + MAX_CLOCK_SKEW_MS) throw badRequest(`${label} está no futuro: confira o relógio do aparelho.`);
  if (ms < now - 24 * 3600_000) throw badRequest(`${label} tem mais de 24h.`);
  return new Date(Math.min(ms, now));
}

export async function sessionRoutes(app: FastifyInstance) {
  // ── Painel: todas as TVs com a sessão ativa de cada uma ──
  app.get("/api/board", { preHandler: authenticate }, async () => {
    const [cfg, stationRows, active] = await Promise.all([
      getSettings(),
      db
        .select({ station: stations, consoleType: consoleTypes })
        .from(stations)
        .innerJoin(consoleTypes, eq(consoleTypes.id, stations.consoleTypeId))
        .where(eq(stations.active, true))
        .orderBy(asc(stations.number)),
      db.select({ id: sessions.id }).from(sessions).where(eq(sessions.status, "active")),
    ]);
    const details = await loadDetails(active.map((a) => a.id));
    return {
      settings: cfg,
      serverTime: Date.now(),
      stations: stationRows.map(({ station, consoleType }) => ({
        ...station,
        consoleType,
        session: details.find((d) => d.stationId === station.id) ?? null,
      })),
    };
  });

  // ── Histórico ──
  app.get("/api/sessions", { preHandler: authenticate }, async (req) => {
    const q = parse(
      z.object({
        from: z.coerce.number().optional(),
        to: z.coerce.number().optional(),
        customerId: zId.optional(),
        stationId: zId.optional(),
        status: z.enum(["active", "closed", "canceled"]).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
      }),
      req.query,
    );
    const ids = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          q.from ? gte(sessions.startedAt, new Date(q.from)) : undefined,
          q.to ? lte(sessions.startedAt, new Date(q.to)) : undefined,
          q.customerId ? eq(sessions.customerId, q.customerId) : undefined,
          q.stationId ? eq(sessions.stationId, q.stationId) : undefined,
          q.status ? eq(sessions.status, q.status) : undefined,
        ),
      )
      .orderBy(desc(sessions.startedAt))
      .limit(q.limit);
    const details = await loadDetails(ids.map((r) => r.id));
    return details.sort((a, b) => +b.startedAt - +a.startedAt);
  });

  app.get("/api/sessions/:id", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const [row] = await loadDetails([id]);
    if (!row) throw notFound("Sessão não encontrada.");
    return row;
  });

  // ── Liberar TV ──
  app.post("/api/sessions", { preHandler: authenticate }, async (req) => {
    const body = parse(
      z
        .object({
          id: zId,
          stationId: zId,
          customerId: zId.nullish(),
          nickname: zOptText,
          gameId: zId.nullish(),
          controllers: z.number().int().min(1).max(8),
          mode: z.enum(["open", "fixed"]),
          plannedMinutes: z.number().int().min(1).max(24 * 60).nullish(),
          startedAt: z.number().optional(),
          addons: z
            .array(z.object({ id: zId, addonId: zId, quantity: z.number().int().min(1).max(8), proportional: z.boolean() }))
            .default([]),
          payments: z.array(zPayment).default([]),
          notes: zOptText,
        })
        .refine((b) => b.mode === "open" || !!b.plannedMinutes, {
          message: "Informe o tempo contratado.",
          path: ["plannedMinutes"],
        }),
      req.body,
    );

    // Reenvio do mesmo id (sincronização offline): devolve o que já existe.
    const [existing] = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, body.id));
    if (existing) return (await loadDetails([body.id]))[0];

    const startedAt = clientTime(body.startedAt, "Horário de início");

    try {
      await db.transaction(async (tx) => {
        const [st] = await tx
          .select({ station: stations, type: consoleTypes })
          .from(stations)
          .innerJoin(consoleTypes, eq(consoleTypes.id, stations.consoleTypeId))
          .where(eq(stations.id, body.stationId));
        if (!st || !st.station.active) throw notFound("TV não encontrada.");

        if (body.customerId) {
          const [c] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, body.customerId));
          if (!c) throw notFound("Cliente não encontrado.");
        }

        const [session] = await tx
          .insert(sessions)
          .values({
            id: body.id,
            stationId: body.stationId,
            customerId: body.customerId ?? null,
            nickname: body.customerId ? null : body.nickname,
            gameId: body.gameId ?? null,
            controllers: body.controllers,
            mode: body.mode,
            plannedMinutes: body.mode === "fixed" ? body.plannedMinutes : null,
            price30: st.type.price30,
            priceHour: st.type.priceHour,
            startedAt,
            notes: body.notes,
            openedBy: req.user.id,
          })
          .returning();

        if (body.addons.length) {
          const catalog = await tx
            .select()
            .from(addons)
            .where(inArray(addons.id, body.addons.map((a) => a.addonId)));
          await tx.insert(sessionAddons).values(
            body.addons.map((a) => {
              const ad = catalog.find((c) => c.id === a.addonId);
              if (!ad) throw notFound("Adicional não encontrado.");
              return {
                id: a.id,
                sessionId: session.id,
                addonId: ad.id,
                name: ad.name,
                chargeType: ad.chargeType,
                unitPrice: ad.price,
                quantity: a.quantity,
                proportional: ad.chargeType === "hourly" && a.proportional,
                addedAfterMinutes: 0,
                createdBy: req.user.id,
              };
            }),
          );
        }

        await recordPayments(tx, session, body.payments, "prepay", req.user.id);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("Esta TV já está em uso.");
      throw err;
    }

    broadcast("board:changed");
    return (await loadDetails([body.id]))[0];
  });

  // ── Consumo ──
  app.post("/api/sessions/:id/items", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ id: zId, productId: zId, quantity: z.number().int().min(1).max(99) }), req.body);
    await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      const [dup] = await tx.select({ id: sessionItems.id }).from(sessionItems).where(eq(sessionItems.id, body.id));
      if (dup) return;
      const [p] = await tx.select().from(products).where(eq(products.id, body.productId));
      if (!p || !p.active) throw notFound("Produto não encontrado.");
      await tx.insert(sessionItems).values({
        id: body.id,
        sessionId: s.id,
        productId: p.id,
        name: p.name,
        unitPrice: p.price,
        unitCost: p.cost,
        quantity: body.quantity,
        createdBy: req.user.id,
      });
      await tx
        .update(products)
        .set({ stock: sql`${products.stock} - ${body.quantity}`, updatedAt: new Date() })
        .where(eq(products.id, p.id));
    });
    broadcast("board:changed");
    return { ok: true };
  });

  app.delete("/api/sessions/:id/items/:itemId", { preHandler: authenticate }, async (req) => {
    const { id, itemId } = parse(z.object({ id: zId, itemId: zId }), req.params);
    await db.transaction(async (tx) => {
      await getActiveSession(tx, id);
      const [item] = await tx
        .delete(sessionItems)
        .where(and(eq(sessionItems.id, itemId), eq(sessionItems.sessionId, id)))
        .returning();
      if (!item) throw notFound("Item não encontrado.");
      if (item.productId) {
        await tx
          .update(products)
          .set({ stock: sql`${products.stock} + ${item.quantity}`, updatedAt: new Date() })
          .where(eq(products.id, item.productId));
      }
      await audit(req.user.id, "session.item_removed", "session", id, item, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  // ── Adicionais ──
  app.post("/api/sessions/:id/addons", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({ id: zId, addonId: zId, quantity: z.number().int().min(1).max(8), proportional: z.boolean() }),
      req.body,
    );
    await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      const [dup] = await tx.select({ id: sessionAddons.id }).from(sessionAddons).where(eq(sessionAddons.id, body.id));
      if (dup) return;
      const [ad] = await tx.select().from(addons).where(eq(addons.id, body.addonId));
      if (!ad) throw notFound("Adicional não encontrado.");
      await tx.insert(sessionAddons).values({
        id: body.id,
        sessionId: s.id,
        addonId: ad.id,
        name: ad.name,
        chargeType: ad.chargeType,
        unitPrice: ad.price,
        quantity: body.quantity,
        proportional: ad.chargeType === "hourly" && body.proportional,
        addedAfterMinutes: elapsedMinutes(s.startedAt, Date.now()),
        createdBy: req.user.id,
      });
    });
    broadcast("board:changed");
    return { ok: true };
  });

  app.delete("/api/sessions/:id/addons/:addonLineId", { preHandler: authenticate }, async (req) => {
    const { id, addonLineId } = parse(z.object({ id: zId, addonLineId: zId }), req.params);
    await db.transaction(async (tx) => {
      await getActiveSession(tx, id);
      const [row] = await tx
        .delete(sessionAddons)
        .where(and(eq(sessionAddons.id, addonLineId), eq(sessionAddons.sessionId, id)))
        .returning();
      if (!row) throw notFound("Adicional não encontrado.");
      await audit(req.user.id, "session.addon_removed", "session", id, row, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  // ── Aumentar tempo (modo definido) ──
  app.post("/api/sessions/:id/extend", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({ minutes: z.number().int().min(1).max(12 * 60), payments: z.array(zPayment).default([]) }),
      req.body,
    );
    await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      if (s.mode !== "fixed") throw badRequest("Só sessões de tempo definido podem ser aumentadas.");
      const [updated] = await tx
        .update(sessions)
        .set({ plannedMinutes: (s.plannedMinutes ?? 0) + body.minutes, updatedAt: new Date() })
        .where(eq(sessions.id, id))
        .returning();
      await recordPayments(tx, updated, body.payments, "prepay", req.user.id);
      await audit(req.user.id, "session.extend", "session", id, { minutes: body.minutes }, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  // ── Pagamento durante a sessão (adiantamento) ──
  app.post("/api/sessions/:id/payments", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ payments: z.array(zPayment).min(1) }), req.body);
    await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      await recordPayments(tx, s, body.payments, "prepay", req.user.id);
    });
    broadcast("board:changed");
    return { ok: true };
  });

  // ── Editar dados da sessão (cliente, jogo, controles) ──
  app.patch("/api/sessions/:id", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({
        customerId: zId.nullish(),
        nickname: zOptText,
        gameId: zId.nullish(),
        controllers: z.number().int().min(1).max(8).optional(),
        notes: zOptText,
      }),
      req.body,
    );
    await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      const paidOnAccount = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.sessionId, id), eq(payments.method, "account")));
      if (paidOnAccount.length && body.customerId !== undefined && body.customerId !== s.customerId) {
        throw badRequest("Já há lançamento na conta do cliente; não é possível trocá-lo.");
      }
      await tx
        .update(sessions)
        .set({
          ...(body.customerId !== undefined
            ? { customerId: body.customerId ?? null, nickname: body.customerId ? null : body.nickname }
            : {}),
          ...(body.gameId !== undefined ? { gameId: body.gameId ?? null } : {}),
          ...(body.controllers ? { controllers: body.controllers } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, id));
    });
    broadcast("board:changed");
    return { ok: true };
  });

  // ── Trocar de TV ──
  app.post("/api/sessions/:id/transfer", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ stationId: zId }), req.body);
    try {
      await db.transaction(async (tx) => {
        const s = await getActiveSession(tx, id);
        const [st] = await tx.select().from(stations).where(eq(stations.id, body.stationId));
        if (!st || !st.active) throw notFound("TV não encontrada.");
        await tx.update(sessions).set({ stationId: st.id, updatedAt: new Date() }).where(eq(sessions.id, id));
        await audit(req.user.id, "session.transfer", "session", id, { from: s.stationId, to: st.id }, tx);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict("A TV de destino está em uso.");
      throw err;
    }
    broadcast("board:changed");
    return { ok: true };
  });

  // ── Fechar a conta ──
  app.post("/api/sessions/:id/close", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(
      z.object({
        endedAt: z.number().optional(),
        chargeExtra: z.boolean().default(false),
        applyTolerance: z.boolean().default(false),
        discount: zMoney.default(0),
        payments: z.array(zPayment).default([]),
        notes: zOptText,
      }),
      req.body,
    );

    const bill = await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      const endedAt = clientTime(body.endedAt, "Horário de saída");
      if (endedAt < s.startedAt) throw badRequest("Horário de saída antes do início.");

      const bill = await billFor(tx, s, { ...body, endedAt });
      const paying = body.payments.reduce((sum, p) => sum + p.amount, 0);
      if (paying !== bill.due) {
        throw new HttpError(
          422,
          `Os pagamentos (${(paying / 100).toFixed(2)}) não fecham com o valor devido (${(bill.due / 100).toFixed(2)}).`,
        );
      }
      await recordPayments(tx, s, body.payments, "close", req.user.id);

      // Congela o valor de cada adicional.
      const addonRows = await tx.select().from(sessionAddons).where(eq(sessionAddons.sessionId, id));
      for (const a of addonRows) {
        await tx
          .update(sessionAddons)
          .set({ total: addonCharge(a, bill.billedMinutes) })
          .where(eq(sessionAddons.id, a.id));
      }

      await tx
        .update(sessions)
        .set({
          status: "closed",
          endedAt,
          chargeExtra: body.chargeExtra,
          toleranceApplied: body.applyTolerance ? bill.toleranceAvailable : 0,
          billedMinutes: bill.billedMinutes,
          timeTotal: bill.timeTotal,
          addonsTotal: bill.addonsTotal,
          itemsTotal: bill.itemsTotal,
          discount: bill.discount,
          total: bill.total,
          paid: bill.total,
          notes: body.notes ?? s.notes,
          closedBy: req.user.id,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, id));

      if (bill.discount > 0) await audit(req.user.id, "session.discount", "session", id, { discount: bill.discount }, tx);
      if (body.applyTolerance && bill.toleranceAvailable > 0) {
        await audit(req.user.id, "session.tolerance", "session", id, { minutes: bill.toleranceAvailable }, tx);
      }
      if (s.mode === "fixed" && bill.extraMinutes > 0 && !body.chargeExtra) {
        await audit(req.user.id, "session.extra_not_charged", "session", id, { minutes: bill.extraMinutes }, tx);
      }
      return bill;
    });

    broadcast("board:changed");
    return { bill, session: (await loadDetails([id]))[0] };
  });

  // ── Cancelar (aberta por engano) ──
  app.post("/api/sessions/:id/cancel", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ reason: z.string().trim().min(3, "informe o motivo") }), req.body);
    await db.transaction(async (tx) => {
      const s = await getActiveSession(tx, id);
      const [items, paid] = await Promise.all([
        tx.select({ id: sessionItems.id }).from(sessionItems).where(eq(sessionItems.sessionId, id)),
        sumPaid(tx, id),
      ]);
      const minutes = elapsedMinutes(s.startedAt, Date.now());
      const isManager = req.user.role === "manager";
      if (!isManager && (items.length > 0 || paid !== 0 || minutes > 10)) {
        throw new HttpError(403, "Só o gestor pode cancelar sessões com consumo, pagamento ou com mais de 10 min.");
      }
      if (paid !== 0) throw badRequest("Devolva os pagamentos antes de cancelar (feche a conta com desconto).");
      if (items.length > 0) throw badRequest("Remova o consumo antes de cancelar.");
      await tx
        .update(sessions)
        .set({ status: "canceled", endedAt: new Date(), closedBy: req.user.id, updatedAt: new Date() })
        .where(eq(sessions.id, id));
      await audit(req.user.id, "session.cancel", "session", id, { reason: body.reason, minutes }, tx);
    });
    broadcast("board:changed");
    return { ok: true };
  });
}
