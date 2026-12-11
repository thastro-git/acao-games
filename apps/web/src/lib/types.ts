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
  /** serverTime − relógio do aparelho no momento da leitura. */
  clockOffset?: number;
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

// ───────────── Estoque ─────────────
export interface Supplier {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  email: string | null;
  contact: string | null;
  notes: string | null;
  active: boolean;
}

export type StockMovementType = "initial" | "purchase" | "session" | "sale" | "return" | "adjust" | "loss" | "inventory" | "cancel";

export interface StockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  balanceAfter: number;
  unitCost: number | null;
  reason: string | null;
  createdAt: string;
  userName: string | null;
}

export interface StockSummary {
  products: number;
  units: number;
  costValue: number;
  saleValue: number;
  low: number;
}

export interface Bill {
  id: string;
  type: "payable" | "receivable";
  description: string;
  categoryId: string | null;
  supplierId: string | null;
  customerId: string | null;
  purchaseId: string | null;
  amount: number;
  dueDate: string;
  status: "open" | "paid" | "canceled";
  paidDate: string | null;
  paidAmount: number | null;
  paymentMethod: string | null;
  groupId: string | null;
  installment: number | null;
  installments: number | null;
  notes: string | null;
  categoryName?: string | null;
  supplierName?: string | null;
  customerName?: string | null;
  overdue?: boolean;
}

export interface Purchase {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  invoiceNumber: string | null;
  date: string;
  total: number;
  notes: string | null;
  status: "done" | "canceled";
  userName: string | null;
  createdAt: string;
  items: { id: string; productId: string; productName: string; quantity: number; unitCost: number }[];
  bills: Bill[];
}

export interface FinanceCategory {
  id: string;
  name: string;
  type: "expense" | "income";
  active: boolean;
}

export interface FinanceSummary {
  payableOverdue: number;
  payableToday: number;
  payableNext7: number;
  payableOpen: number;
  receivableOverdue: number;
  receivableOpen: number;
  customersDebt: number;
}

export interface CashFlow {
  days: { day: string; sales: number; receivables: number; payables: number; projectedIn: number; projectedOut: number; balance: number }[];
  byMethod: Record<string, number>;
  totals: { sales: number; receivables: number; payables: number; net: number; projectedIn: number; projectedOut: number };
}

export interface MonthResult {
  month: string;
  sessions: number;
  sales: number;
  gross: { time: number; addons: number; consumption: number; counter: number };
  discounts: number;
  netRevenue: number;
  cost: number;
  grossProfit: number;
  expenses: Record<string, number>;
  expensesTotal: number;
  otherIncome: Record<string, number>;
  otherIncomeTotal: number;
  result: number;
}

export interface Dashboard {
  period: { from: string; to: string };
  kpis: {
    revenue: number;
    sessionsRevenue: number;
    counterRevenue: number;
    timeRevenue: number;
    consumptionRevenue: number;
    discounts: number;
    sessions: number;
    counterSales: number;
    avgTicket: number;
    minutesPlayed: number;
    avgMinutes: number;
    uniqueCustomers: number;
    newCustomers: number;
    avgControllers: number;
    productMargin: number;
  };
  daily: { day: string; sessions: number; counter: number; count: number }[];
  byConsole: { name: string; sessions: number; minutes: number; revenue: number }[];
  byStation: { name: string; sessions: number; minutes: number; revenue: number }[];
  byHour: { hour: number; sessions: number; revenue: number }[];
  byWeekday: { dow: number; sessions: number; revenue: number }[];
  topGames: { name: string; sessions: number; minutes: number }[];
  topProducts: { name: string; quantity: number; revenue: number; cost: number; margin: number }[];
  topCustomers: { name: string; visits: number; total: number; minutes: number }[];
  modes: { mode: string; sessions: number; extraCharged: number; extraWaived: number; tolerance: number }[];
  paymentMethods: { method: string; total: number }[];
}
