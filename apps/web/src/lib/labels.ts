import type { StockMovementType } from "./types";

/** Formas de pagamento de contas (inclui transferência e boleto). */
export const BILL_METHODS = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  transfer: "Transferência",
  boleto: "Boleto",
} as const;
export type BillMethod = keyof typeof BILL_METHODS;

export const METHOD_LABEL: Record<string, string> = {
  ...BILL_METHODS,
  account: "Conta do cliente",
};

export const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  initial: "Estoque inicial",
  purchase: "Entrada (compra)",
  session: "Consumo em TV",
  sale: "Venda balcão",
  return: "Devolução",
  adjust: "Ajuste",
  loss: "Perda",
  inventory: "Inventário",
  cancel: "Cancelamento",
};
