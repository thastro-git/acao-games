import { eq, sql } from "drizzle-orm";
import type { Tx } from "./db";
import { products, stockMovements } from "./db/schema";
import { notFound } from "./http";

export type StockMoveType =
  | "initial"
  | "purchase"
  | "session"
  | "sale"
  | "return"
  | "adjust"
  | "loss"
  | "inventory"
  | "cancel";

/**
 * Muda o estoque de um produto e registra a movimentação com o saldo depois.
 * quantity > 0 entra, < 0 sai. Estoque pode ficar negativo (venda antes de lançar a compra).
 */
export async function moveStock(
  tx: Tx,
  m: {
    productId: string;
    quantity: number;
    type: StockMoveType;
    userId: string;
    unitCost?: number | null;
    reason?: string | null;
    sessionId?: string | null;
    saleId?: string | null;
    purchaseId?: string | null;
  },
) {
  if (m.quantity === 0) return;
  const [p] = await tx
    .update(products)
    .set({ stock: sql`${products.stock} + ${m.quantity}`, updatedAt: new Date() })
    .where(eq(products.id, m.productId))
    .returning({ stock: products.stock, cost: products.cost });
  if (!p) throw notFound("Produto não encontrado.");
  await tx.insert(stockMovements).values({
    productId: m.productId,
    type: m.type,
    quantity: m.quantity,
    balanceAfter: p.stock,
    unitCost: m.unitCost ?? p.cost,
    reason: m.reason ?? null,
    sessionId: m.sessionId ?? null,
    saleId: m.saleId ?? null,
    purchaseId: m.purchaseId ?? null,
    createdBy: m.userId,
  });
}

/**
 * Custo médio ponderado após uma compra.
 * Com estoque zerado ou negativo, vale o custo da compra.
 */
export function averageCost(currentStock: number, currentCost: number, qty: number, unitCost: number): number {
  if (currentStock <= 0) return unitCost;
  return Math.round((currentStock * currentCost + qty * unitCost) / (currentStock + qty));
}
