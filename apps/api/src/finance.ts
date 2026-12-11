import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB, Tx } from "./db";
import { cashMovements, cashRegisters, customerLedger, customers, payments } from "./db/schema";
import { badRequest, conflict, zId } from "./http";

export const zPayment = z.object({
  id: zId,
  method: z.enum(["cash", "pix", "debit", "credit", "account"]),
  /** Negativo = devolução. */
  amount: z.number().int().min(-100_000_00).max(100_000_00),
});
export type PaymentInput = z.infer<typeof zPayment>;
export type PaymentStage = "prepay" | "close" | "sale" | "account";

/** Caixa aberto agora (ou null). */
export async function openRegister(tx: Tx | DB) {
  const [row] = await tx.select().from(cashRegisters).where(eq(cashRegisters.status, "open"));
  return row ?? null;
}

/** Lança uma mudança no saldo do cliente e grava no extrato. */
export async function changeBalance(
  tx: Tx,
  entry: {
    customerId: string;
    amount: number;
    type: "session" | "sale" | "payment" | "adjustment" | "cancel";
    description: string;
    sessionId?: string | null;
    saleId?: string | null;
    paymentId?: string | null;
    userId: string;
  },
) {
  if (entry.amount === 0) return;
  const [c] = await tx
    .update(customers)
    .set({ balance: sql`${customers.balance} + ${entry.amount}`, updatedAt: new Date() })
    .where(eq(customers.id, entry.customerId))
    .returning({ balance: customers.balance });
  if (!c) throw badRequest("Cliente não encontrado.");
  await tx.insert(customerLedger).values({
    customerId: entry.customerId,
    amount: entry.amount,
    balanceAfter: c.balance,
    type: entry.type,
    description: entry.description,
    sessionId: entry.sessionId ?? null,
    saleId: entry.saleId ?? null,
    paymentId: entry.paymentId ?? null,
    createdBy: entry.userId,
  });
}

/**
 * Grava pagamentos de uma sessão, venda ou conta de cliente.
 *  - Dinheiro, Pix e cartão entram no caixa aberto (sem caixa aberto: erro).
 *  - "Conta do cliente" não passa pelo caixa: debita o saldo do cliente.
 * Reenviar o mesmo id (sincronização offline) não duplica.
 */
export async function recordPayments(
  tx: Tx,
  ref: { sessionId?: string | null; saleId?: string | null; customerId?: string | null; description: string },
  list: PaymentInput[],
  stage: PaymentStage,
  userId: string,
) {
  const real = list.filter((p) => p.amount !== 0);
  if (real.length === 0) return;

  const needsRegister = real.some((p) => p.method !== "account");
  const register = needsRegister ? await openRegister(tx) : null;
  if (needsRegister && !register) throw conflict("O caixa está fechado. Abra o caixa para receber pagamentos.");

  for (const p of real) {
    if (p.method === "account" && !ref.customerId) {
      throw badRequest("Para lançar na conta, selecione um cliente cadastrado.");
    }
    const inserted = await tx
      .insert(payments)
      .values({
        id: p.id,
        sessionId: ref.sessionId ?? null,
        saleId: ref.saleId ?? null,
        customerId: ref.customerId ?? null,
        registerId: p.method === "account" ? null : register!.id,
        method: p.method,
        amount: p.amount,
        stage,
        createdBy: userId,
      })
      .onConflictDoNothing()
      .returning({ id: payments.id });
    if (inserted.length === 0) continue; // já gravado antes

    if (p.method === "account") {
      await changeBalance(tx, {
        customerId: ref.customerId!,
        amount: -p.amount,
        type: ref.saleId ? "sale" : "session",
        description: ref.description,
        sessionId: ref.sessionId,
        saleId: ref.saleId,
        paymentId: p.id,
        userId,
      });
    }
  }
}

/** Totais do caixa e quanto deve haver em dinheiro na gaveta. */
export async function cashSummary(tx: Tx | DB, registerId: string, openingAmount: number) {
  const total = sql<number>`coalesce(sum(${payments.amount}), 0)::int`;
  const byMethodRows = await tx
    .select({ method: payments.method, total })
    .from(payments)
    .where(eq(payments.registerId, registerId))
    .groupBy(payments.method);
  const moveTotal = sql<number>`coalesce(sum(${cashMovements.amount}), 0)::int`;
  const moveRows = await tx
    .select({ type: cashMovements.type, total: moveTotal })
    .from(cashMovements)
    .where(eq(cashMovements.registerId, registerId))
    .groupBy(cashMovements.type);

  const byMethod: Record<string, number> = {};
  for (const r of byMethodRows) byMethod[r.method] = Number(r.total);
  const withdrawals = Number(moveRows.find((r) => r.type === "withdrawal")?.total ?? 0);
  const deposits = Number(moveRows.find((r) => r.type === "deposit")?.total ?? 0);
  const received = Object.values(byMethod).reduce((a, b) => a + b, 0);
  const expectedCash = openingAmount + (byMethod.cash ?? 0) + deposits - withdrawals;
  return { byMethod, received, withdrawals, deposits, expectedCash };
}
