import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Tx } from "./db";
import { bills, cashMovements } from "./db/schema";
import { badRequest, conflict, notFound } from "./http";
import { openRegister } from "./finance";

/** "2026-01-31" + 1 mês → "2026-02-28" (ajusta o fim do mês). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Hoje no fuso de Brasília (AAAA-MM-DD). */
export function todayBR(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

/** Divide um total em parcelas inteiras; a diferença de centavos vai na primeira. */
export function splitInstallments(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  const parts = Array.from({ length: n }, () => base);
  parts[0] += total - base * n;
  return parts;
}

export interface NewBills {
  type: "payable" | "receivable";
  description: string;
  categoryId?: string | null;
  supplierId?: string | null;
  customerId?: string | null;
  purchaseId?: string | null;
  amount: number;
  firstDueDate: string;
  /** "installments": divide o valor em N parcelas. "recurring": repete o valor N meses. */
  split: "single" | "installments" | "recurring";
  count: number;
  notes?: string | null;
  userId: string;
}

export async function createBills(tx: Tx, b: NewBills) {
  const n = b.split === "single" ? 1 : Math.max(1, Math.min(b.count, 120));
  const amounts = b.split === "installments" ? splitInstallments(b.amount, n) : Array.from({ length: n }, () => b.amount);
  const groupId = n > 1 ? randomUUID() : null;
  const rows = amounts.map((amount, i) => ({
    type: b.type,
    description: n > 1 && b.split === "installments" ? `${b.description} (${i + 1}/${n})` : b.description,
    categoryId: b.categoryId ?? null,
    supplierId: b.supplierId ?? null,
    customerId: b.customerId ?? null,
    purchaseId: b.purchaseId ?? null,
    amount,
    dueDate: addMonths(b.firstDueDate, i),
    groupId,
    installment: n > 1 ? i + 1 : null,
    installments: n > 1 ? n : null,
    notes: b.notes ?? null,
    createdBy: b.userId,
  }));
  return tx.insert(bills).values(rows).returning();
}

/**
 * Dá baixa numa conta. Com "fromCash", o dinheiro sai (ou entra) da gaveta do caixa aberto
 * como sangria (ou suprimento), para o fechamento do caixa bater.
 */
export async function payBill(
  tx: Tx,
  id: string,
  p: { paidDate: string; paidAmount: number; method: string; fromCash: boolean; userId: string },
) {
  const [bill] = await tx.select().from(bills).where(eq(bills.id, id));
  if (!bill) throw notFound("Conta não encontrada.");
  if (bill.status !== "open") throw conflict("Esta conta já foi baixada ou cancelada.");

  let cashMovementId: string | null = null;
  if (p.fromCash) {
    if (p.method !== "cash") throw badRequest("Só pagamento em dinheiro pode sair do caixa.");
    const reg = await openRegister(tx);
    if (!reg) throw conflict("O caixa está fechado: abra o caixa ou desmarque 'usar dinheiro do caixa'.");
    cashMovementId = randomUUID();
    await tx.insert(cashMovements).values({
      id: cashMovementId,
      registerId: reg.id,
      type: bill.type === "payable" ? "withdrawal" : "deposit",
      amount: p.paidAmount,
      reason: `${bill.type === "payable" ? "Pagamento" : "Recebimento"}: ${bill.description}`,
      createdBy: p.userId,
    });
  }

  const [row] = await tx
    .update(bills)
    .set({
      status: "paid",
      paidDate: p.paidDate,
      paidAmount: p.paidAmount,
      paymentMethod: p.method,
      cashMovementId,
      paidBy: p.userId,
      updatedAt: new Date(),
    })
    .where(eq(bills.id, id))
    .returning();
  return row;
}
