import type { PaymentMethod } from "@acao/core";

export interface User {
  id: string;
  name: string;
  role: "manager" | "attendant";
}

export interface Settings {
  businessName: string;
  toleranceMinutes: number;
  warnBeforeMinutes: number;
  extraAlertEveryMinutes: number;
}

export interface ConsoleType {
  id: string;
  name: string;
  price30: number;
  priceHour: number;
  active: boolean;
}

export interface Station {
  id: string;
  number: number;
  name: string;
  consoleTypeId: string;
  active: boolean;
}

export interface Game {
  id: string;
  name: string;
  consoleTypeId: string | null;
  active: boolean;
}

export interface Addon {
  id: string;
  name: string;
  chargeType: "fixed" | "hourly";
  price: number;
  proportionalDefault: boolean;
  active: boolean;
}

export interface Product {
  id: string;
  name: string;
  category: string | null;
  barcode: string | null;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  active: boolean;
}

export interface Customer {
  id: string;
  name: string;
  nickname: string | null;
  phone: string | null;
  document: string | null;
  birthDate: string | null;
  notes: string | null;
  isChild: boolean;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianAddress: string | null;
  balance: number;
  active: boolean;
}

export interface SessionAddon {
  id: string;
  addonId: string | null;
  name: string;
  chargeType: "fixed" | "hourly";
  unitPrice: number;
  quantity: number;
  proportional: boolean;
  addedAfterMinutes: number;
  total: number;
}

export interface SessionItem {
  id: string;
  productId: string | null;
  name: string;
  unitPrice: number;
  quantity: number;
  createdAt: string;
}

export interface Payment {
  id: string;
  method: PaymentMethod;
  amount: number;
  stage: "prepay" | "close" | "sale" | "account";
  createdAt: string;
}

export interface Session {
  id: string;
  stationId: string;
  stationName: string;
  stationNumber: number;
  consoleName: string;
  customerId: string | null;
  customerName: string | null;
  customerIsChild: boolean | null;
  customerBalance: number | null;
  nickname: string | null;
  gameId: string | null;
  gameName: string | null;
  controllers: number;
  mode: "open" | "fixed";
  plannedMinutes: number | null;
  price30: number;
  priceHour: number;
  startedAt: string;
  endedAt: string | null;
  status: "active" | "closed" | "canceled";
  chargeExtra: boolean;
  toleranceApplied: number;
  billedMinutes: number | null;
  timeTotal: number;
  addonsTotal: number;
  itemsTotal: number;
  discount: number;
  total: number;
  paid: number;
  notes: string | null;
  openedByName: string | null;
  addons: SessionAddon[];
  items: SessionItem[];
  payments: Payment[];
}

export interface BoardStation extends Station {
  consoleType: ConsoleType;
  session: Session | null;
}

export interface Board {
  settings: Settings;
  serverTime: number;
  stations: BoardStation[];
}

export interface CashPayment extends Payment {
  origin: string;
  userName: string | null;
  customerName: string | null;
  sessionId: string | null;
  saleId: string | null;
}

export interface CashMovement {
  id: string;
  type: "withdrawal" | "deposit";
  amount: number;
  reason: string | null;
  userName: string | null;
  createdAt: string;
}

export interface CashRegister {
  id: string;
  status: "open" | "closed";
  openingAmount: number;
  openedAt: string;
  openedByName: string | null;
  expectedCash: number | null;
  countedCash: number | null;
  difference: number | null;
  closedAt: string | null;
  closedByName: string | null;
  notes: string | null;
  received?: number;
}

export interface CashDetail {
  register: CashRegister;
  summary: {
    byMethod: Partial<Record<PaymentMethod, number>>;
    received: number;
    withdrawals: number;
    deposits: number;
    expectedCash: number | null;
  };
  movements: CashMovement[];
  payments: CashPayment[];
}

export interface Sale {
  id: string;
  customerId: string | null;
  customerName: string | null;
  status: "closed" | "canceled";
  subtotal: number;
  discount: number;
  total: number;
  userName: string | null;
  createdAt: string;
  items: { id: string; name: string; unitPrice: number; quantity: number }[];
  payments: Payment[];
}

export interface LedgerEntry {
  id: string;
  amount: number;
  balanceAfter: number;
  type: "session" | "sale" | "payment" | "adjustment" | "cancel";
  description: string;
  userName: string | null;
  createdAt: string;
}
