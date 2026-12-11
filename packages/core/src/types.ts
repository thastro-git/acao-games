export const PAYMENT_METHODS = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Cartão de débito",
  credit: "Cartão de crédito",
  account: "Conta do cliente",
} as const;

export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export const ROLES = { manager: "Gestor", attendant: "Atendente" } as const;
export type Role = keyof typeof ROLES;
