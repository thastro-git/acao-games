import { and, asc, desc, eq, ilike, inArray, lte, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createBills, payBill, todayBR } from "../bills";
import { db } from "../db";
import { bills, financeCategories, products, purchaseItems, purchases, stockMovements, suppliers, users } from "../db/schema";
import { audit, authenticate, badRequest, conflict, notFound, parse, requireManager, zId, zMoney, zOptText } from "../http";
import { broadcast } from "../realtime";
import { averageCost, moveStock } from "../stock";

const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data inválida");

const productBase = {
  name: z.string().trim().min(1).max(120),
  category: zOptText,
  barcode: zOptText,
  price: zMoney,
  cost: zMoney,
  minStock: z.number().int().min(0),
  active: z.boolean().default(true),
};

export async function stockRoutes(app: FastifyInstance) {
  // ───────────── Produtos ─────────────
  app.get("/api/products", { preHandler: authenticate }, async (req) => {
    const q = parse(z.object({ q: z.string().optional(), active: z.enum(["true", "false"]).optional() }), req.query);
    return db
      .select()
      .from(products)
      .where(
        and(
          q.active ? eq(products.active, q.active === "true") : undefined,
          q.q ? or(ilike(products.name, `%${q.q}%`), eq(products.barcode, q.q)) : undefined,
        ),
      )
      .orderBy(asc(products.name));
  });

  app.get("/api/products/:id", { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const [row] = await db.select().from(products).where(eq(products.id, id));
    if (!row) throw notFound();
    return row;
  });

  /** Cadastro: o estoque inicial vira a primeira movimentação. */
  app.post("/api/products", { preHandler: requireManager }, async (req) => {
    const body = parse(z.object({ ...productBase, stock: z.number().int().default(0) }), req.body);
    const row = await db.transaction(async (tx) => {
      const { stock, ...data } = body;
      const [p] = await tx.insert(products).values({ ...data, stock: 0 }).returning();
      await moveStock(tx, { productId: p.id, quantity: stock, type: "initial", reason: "Estoque inicial", userId: req.user.id });
      await audit(req.user.id, "products.create", "products", p.id, body, tx);
      return p;
    });
    broadcast("catalog:changed", { entity: "products" });
    return row;
  });

  /** Edição: o estoque só muda por entrada, ajuste ou inventário (fica registrado). */
  app.put("/api/products/:id", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object(productBase), req.body);
    const [row] = await db
      .update(products)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(products.id, id))
      .returning();
    if (!row) throw notFound();
    await audit(req.user.id, "products.update", "products", id, body);
    broadcast("catalog:changed", { entity: "products" });
    return row;
  });

  app.get("/api/products/:id/movements", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    return db
      .select({ movement: stockMovements, userName: users.name })
      .from(stockMovements)
      .leftJoin(users, eq(users.id, stockMovements.createdBy))
      .where(eq(stockMovements.productId, id))
      .orderBy(desc(stockMovements.createdAt))
      .limit(300)
      .then((rows) => rows.map((r) => ({ ...r.movement, userName: r.userName })));
  });

  // ───────────── Ajuste e inventário ─────────────
  app.post("/api/stock/adjust", { preHandler: requireManager }, async (req) => {
    const body = parse(
      z.object({
        productId: zId,
        type: z.enum(["adjust", "loss"]),
        quantity: z
          .number()
          .int()
          .refine((v) => v !== 0, "informe a quantidade"),
        reason: z.string().trim().min(3, "informe o motivo").max(200),
      }),
      req.body,
    );
    if (body.type === "loss" && body.quantity > 0) throw badRequest("Perda deve ser uma saída (quantidade negativa).");
    await db.transaction(async (tx) => {
      await moveStock(tx, { ...body, userId: req.user.id });
      await audit(req.user.id, `stock.${body.type}`, "products", body.productId, body, tx);
    });
    broadcast("catalog:changed", { entity: "products" });
    return { ok: true };
  });

  /** Inventário: informa o que foi contado; a diferença vira movimentação. */
  app.post("/api/stock/inventory", { preHandler: requireManager }, async (req) => {
    const body = parse(
      z.object({
        items: z.array(z.object({ productId: zId, counted: z.number().int().min(0) })).min(1),
        notes: zOptText,
      }),
      req.body,
    );
    const result = await db.transaction(async (tx) => {
      const current = await tx
        .select({ id: products.id, stock: products.stock, name: products.name })
        .from(products)
        .where(inArray(products.id, body.items.map((i) => i.productId)));
      const changes: { name: string; from: number; to: number }[] = [];
      for (const it of body.items) {
        const p = current.find((c) => c.id === it.productId);
        if (!p) continue;
        const diff = it.counted - p.stock;
        if (diff === 0) continue;
        await moveStock(tx, {
          productId: p.id,
          quantity: diff,
          type: "inventory",
          reason: body.notes ?? "Inventário",
          userId: req.user.id,
        });
        changes.push({ name: p.name, from: p.stock, to: it.counted });
      }
      await audit(req.user.id, "stock.inventory", "products", null, { changes, notes: body.notes }, tx);
      return changes;
    });
    broadcast("catalog:changed", { entity: "products" });
    return { changes: result };
  });

  app.get("/api/stock/low", { preHandler: authenticate }, async () =>
    db
      .select()
      .from(products)
      .where(and(eq(products.active, true), lte(products.stock, products.minStock)))
      .orderBy(asc(products.name)),
  );

  // ───────────── Compras (entradas) ─────────────
  app.get("/api/purchases", { preHandler: requireManager }, async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }), req.query);
    const rows = await db
      .select({ purchase: purchases, supplierName: suppliers.name, userName: users.name })
      .from(purchases)
      .leftJoin(suppliers, eq(suppliers.id, purchases.supplierId))
      .leftJoin(users, eq(users.id, purchases.createdBy))
      .orderBy(desc(purchases.date), desc(purchases.createdAt))
      .limit(q.limit);
    const ids = rows.map((r) => r.purchase.id);
    const [items, billRows] = ids.length
      ? await Promise.all([
          db
            .select({ item: purchaseItems, productName: products.name })
            .from(purchaseItems)
            .innerJoin(products, eq(products.id, purchaseItems.productId))
            .where(inArray(purchaseItems.purchaseId, ids)),
          db.select().from(bills).where(inArray(bills.purchaseId, ids)).orderBy(asc(bills.dueDate)),
        ])
      : [[], []];
    return rows.map((r) => ({
      ...r.purchase,
      supplierName: r.supplierName,
      userName: r.userName,
      items: items.filter((i) => i.item.purchaseId === r.purchase.id).map((i) => ({ ...i.item, productName: i.productName })),
      bills: billRows.filter((b) => b.purchaseId === r.purchase.id),
    }));
  });

  app.post("/api/purchases", { preHandler: requireManager }, async (req) => {
    const body = parse(
      z.object({
        id: zId,
        supplierId: zId.nullish(),
        invoiceNumber: zOptText,
        date: zDate,
        items: z
          .array(z.object({ id: zId, productId: zId, quantity: z.number().int().min(1).max(100_000), unitCost: zMoney }))
          .min(1, "adicione pelo menos um produto"),
        notes: zOptText,
        /** Como a compra foi paga: já paga, a pagar (parcelas) ou sem lançamento financeiro. */
        payment: z.discriminatedUnion("mode", [
          z.object({ mode: z.literal("none") }),
          z.object({ mode: z.literal("paid"), method: z.enum(["cash", "pix", "debit", "credit", "transfer", "boleto"]), fromCash: z.boolean() }),
          z.object({ mode: z.literal("payable"), installments: z.number().int().min(1).max(36), firstDueDate: zDate }),
        ]),
      }),
      req.body,
    );
    const [dup] = await db.select({ id: purchases.id }).from(purchases).where(eq(purchases.id, body.id));
    if (dup) return { ok: true, id: body.id };

    await db.transaction(async (tx) => {
      const total = body.items.reduce((s, i) => s + i.quantity * i.unitCost, 0);
      await tx.insert(purchases).values({
        id: body.id,
        supplierId: body.supplierId ?? null,
        invoiceNumber: body.invoiceNumber,
        date: body.date,
        total,
        notes: body.notes,
        createdBy: req.user.id,
      });
      await tx.insert(purchaseItems).values(body.items.map((i) => ({ ...i, purchaseId: body.id })));

      for (const it of body.items) {
        const [p] = await tx.select().from(products).where(eq(products.id, it.productId));
        if (!p) throw notFound("Produto não encontrado.");
        // Custo médio ponderado com o estoque atual.
        await tx
          .update(products)
          .set({ cost: averageCost(p.stock, p.cost, it.quantity, it.unitCost) })
          .where(eq(products.id, p.id));
        await moveStock(tx, {
          productId: p.id,
          quantity: it.quantity,
          type: "purchase",
          unitCost: it.unitCost,
          purchaseId: body.id,
          reason: body.invoiceNumber ? `NF ${body.invoiceNumber}` : null,
          userId: req.user.id,
        });
      }

      if (body.payment.mode !== "none" && total > 0) {
        const [cat] = await tx
          .select({ id: financeCategories.id })
          .from(financeCategories)
          .where(and(eq(financeCategories.type, "expense"), eq(financeCategories.name, "Mercadorias")));
        let supplierName = "";
        if (body.supplierId) {
          const [s] = await tx.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, body.supplierId));
          supplierName = s?.name ?? "";
        }
        const description = `Compra${supplierName ? ` ${supplierName}` : ""}${body.invoiceNumber ? ` NF ${body.invoiceNumber}` : ""}`;
        const created = await createBills(tx, {
          type: "payable",
          description,
          categoryId: cat?.id ?? null,
          supplierId: body.supplierId ?? null,
          purchaseId: body.id,
          amount: total,
          firstDueDate: body.payment.mode === "payable" ? body.payment.firstDueDate : body.date,
          split: body.payment.mode === "payable" && body.payment.installments > 1 ? "installments" : "single",
          count: body.payment.mode === "payable" ? body.payment.installments : 1,
          userId: req.user.id,
        });
        if (body.payment.mode === "paid") {
          await payBill(tx, created[0].id, {
            paidDate: body.date > todayBR() ? todayBR() : body.date,
            paidAmount: total,
            method: body.payment.method,
            fromCash: body.payment.fromCash,
            userId: req.user.id,
          });
        }
      }
      await audit(req.user.id, "purchase.create", "purchase", body.id, { total, items: body.items.length }, tx);
    });
    broadcast("catalog:changed", { entity: "products" });
    broadcast("board:changed");
    return { ok: true, id: body.id };
  });

  /** Cancela a entrada: tira do estoque e cancela as parcelas ainda não pagas. */
  app.post("/api/purchases/:id/cancel", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(z.object({ reason: z.string().trim().min(3, "informe o motivo") }), req.body);
    await db.transaction(async (tx) => {
      const [pur] = await tx.select().from(purchases).where(eq(purchases.id, id));
      if (!pur) throw notFound("Compra não encontrada.");
      if (pur.status === "canceled") throw conflict("Compra já cancelada.");
      const paid = await tx
        .select({ id: bills.id })
        .from(bills)
        .where(and(eq(bills.purchaseId, id), eq(bills.status, "paid")));
      if (paid.length) throw conflict("Há parcelas já pagas desta compra. Estorne-as no financeiro antes de cancelar.");
      const items = await tx.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, id));
      for (const it of items) {
        await moveStock(tx, {
          productId: it.productId,
          quantity: -it.quantity,
          type: "cancel",
          reason: `Compra cancelada: ${body.reason}`,
          purchaseId: id,
          userId: req.user.id,
        });
      }
      await tx
        .update(bills)
        .set({ status: "canceled", updatedAt: new Date() })
        .where(and(eq(bills.purchaseId, id), eq(bills.status, "open")));
      await tx.update(purchases).set({ status: "canceled" }).where(eq(purchases.id, id));
      await audit(req.user.id, "purchase.cancel", "purchase", id, body, tx);
    });
    broadcast("catalog:changed", { entity: "products" });
    return { ok: true };
  });

  // Totais rápidos para a tela de estoque.
  app.get("/api/stock/summary", { preHandler: requireManager }, async () => {
    const [row] = await db
      .select({
        products: sql<number>`count(*)::int`,
        units: sql<number>`coalesce(sum(greatest(${products.stock}, 0)), 0)::int`,
        costValue: sql<number>`coalesce(sum(greatest(${products.stock}, 0) * ${products.cost}), 0)::bigint`,
        saleValue: sql<number>`coalesce(sum(greatest(${products.stock}, 0) * ${products.price}), 0)::bigint`,
        low: sql<number>`count(*) filter (where ${products.stock} <= ${products.minStock})::int`,
      })
      .from(products)
      .where(eq(products.active, true));
    return { ...row, costValue: Number(row.costValue), saleValue: Number(row.saleValue) };
  });
}
