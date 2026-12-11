import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Valores em dinheiro: inteiros em centavos. */
const money = (name: string) => integer(name).notNull().default(0);
const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// ───────────────────────── Acesso ─────────────────────────

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["manager", "attendant"] }).notNull().default("attendant"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Configurações gerais (uma linha só, id = 1). Editável só pelo gestor. */
export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  businessName: text("business_name").notNull().default("Ação Games"),
  /** Tolerância máxima (min) que o atendente pode aceitar ao fechar. 0 = desligada. */
  toleranceMinutes: integer("tolerance_minutes").notNull().default(5),
  warnBeforeMinutes: integer("warn_before_minutes").notNull().default(2),
  extraAlertEveryMinutes: integer("extra_alert_every_minutes").notNull().default(15),
  updatedAt: updatedAt(),
});

// ───────────────────────── Cadastros ─────────────────────────

export const consoleTypes = pgTable("console_types", {
  id: id(),
  name: text("name").notNull(),
  price30: money("price_30"),
  priceHour: money("price_hour"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Cada TV + videogame. */
export const stations = pgTable("stations", {
  id: id(),
  number: integer("number").notNull().unique(),
  name: text("name").notNull(),
  consoleTypeId: uuid("console_type_id").notNull().references(() => consoleTypes.id),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const games = pgTable("games", {
  id: id(),
  name: text("name").notNull(),
  /** Plataforma em que o jogo está disponível (null = todas). */
  consoleTypeId: uuid("console_type_id").references(() => consoleTypes.id),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Controle extra, headset... */
export const addons = pgTable("addons", {
  id: id(),
  name: text("name").notNull(),
  chargeType: text("charge_type", { enum: ["fixed", "hourly"] }).notNull(),
  price: money("price"),
  /** Padrão ao incluir: cobrar metade quando o resto for até 30 min. Vem desmarcado. */
  proportionalDefault: boolean("proportional_default").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const products = pgTable("products", {
  id: id(),
  name: text("name").notNull(),
  category: text("category"),
  barcode: text("barcode"),
  price: money("price"),
  cost: money("cost"),
  stock: integer("stock").notNull().default(0),
  minStock: integer("min_stock").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const customers = pgTable(
  "customers",
  {
    id: id(),
    name: text("name").notNull(),
    nickname: text("nickname"),
    phone: text("phone"),
    document: text("document"),
    birthDate: text("birth_date"),
    notes: text("notes"),
    isChild: boolean("is_child").notNull().default(false),
    /** Responsável legal (obrigatório quando isChild). */
    guardianName: text("guardian_name"),
    guardianPhone: text("guardian_phone"),
    guardianAddress: text("guardian_address"),
    /** Saldo da conta: positivo = crédito (haver), negativo = deve. */
    balance: integer("balance").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("customers_name_idx").on(t.name)],
);

// ───────────────────────── Operação ─────────────────────────

export const sessions = pgTable(
  "sessions",
  {
    /** Gerado pelo aparelho (permite criar offline). */
    id: uuid("id").primaryKey(),
    stationId: uuid("station_id").notNull().references(() => stations.id),
    customerId: uuid("customer_id").references(() => customers.id),
    /** Cliente indefinido: só um apelido para identificar (sem histórico). */
    nickname: text("nickname"),
    gameId: uuid("game_id").references(() => games.id),
    controllers: integer("controllers").notNull().default(1),
    mode: text("mode", { enum: ["open", "fixed"] }).notNull(),
    plannedMinutes: integer("planned_minutes"),
    /** Preços congelados na abertura. */
    price30: integer("price_30").notNull(),
    priceHour: integer("price_hour").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    status: text("status", { enum: ["active", "closed", "canceled"] }).notNull().default("active"),
    chargeExtra: boolean("charge_extra").notNull().default(false),
    toleranceApplied: integer("tolerance_applied").notNull().default(0),
    billedMinutes: integer("billed_minutes"),
    timeTotal: money("time_total"),
    addonsTotal: money("addons_total"),
    itemsTotal: money("items_total"),
    discount: money("discount"),
    total: money("total"),
    paid: money("paid"),
    notes: text("notes"),
    openedBy: uuid("opened_by").references(() => users.id),
    closedBy: uuid("closed_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("sessions_started_idx").on(t.startedAt),
    index("sessions_customer_idx").on(t.customerId),
    // Uma TV só pode ter uma sessão ativa por vez.
    uniqueIndex("sessions_one_active_per_station").on(t.stationId).where(sql`status = 'active'`),
  ],
);

export const sessionAddons = pgTable("session_addons", {
  id: uuid("id").primaryKey(),
  sessionId: uuid("session_id").notNull().references(() => sessions.id),
  addonId: uuid("addon_id").references(() => addons.id),
  name: text("name").notNull(),
  chargeType: text("charge_type", { enum: ["fixed", "hourly"] }).notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull().default(1),
  proportional: boolean("proportional").notNull().default(false),
  addedAfterMinutes: integer("added_after_minutes").notNull().default(0),
  total: money("total"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

/** Consumo lançado na sessão (refri, salgado...). */
export const sessionItems = pgTable("session_items", {
  id: uuid("id").primaryKey(),
  sessionId: uuid("session_id").notNull().references(() => sessions.id),
  productId: uuid("product_id").references(() => products.id),
  name: text("name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  unitCost: integer("unit_cost").notNull().default(0),
  quantity: integer("quantity").notNull().default(1),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id").references(() => sessions.id),
    saleId: uuid("sale_id").references(() => sales.id),
    customerId: uuid("customer_id").references(() => customers.id),
    /** Caixa em que o dinheiro entrou (null para "conta do cliente"). */
    registerId: uuid("register_id").references(() => cashRegisters.id),
    method: text("method", { enum: ["cash", "pix", "debit", "credit", "account"] }).notNull(),
    amount: integer("amount").notNull(),
    /**
     * prepay = antecipado na sessão · close = fechamento da sessão
     * sale = venda balcão · account = cliente pagando a conta / deixando crédito
     */
    stage: text("stage", { enum: ["prepay", "close", "sale", "account"] }).notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_created_idx").on(t.createdAt),
    index("payments_register_idx").on(t.registerId),
  ],
);

// ───────────────────────── Caixa ─────────────────────────

/** Caixa da loja: um aberto por vez, compartilhado por todos os aparelhos. */
export const cashRegisters = pgTable(
  "cash_registers",
  {
    id: id(),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    openingAmount: money("opening_amount"),
    openedBy: uuid("opened_by").references(() => users.id),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    /** Preenchidos no fechamento. */
    expectedCash: integer("expected_cash"),
    countedCash: integer("counted_cash"),
    difference: integer("difference"),
    closedBy: uuid("closed_by").references(() => users.id),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    notes: text("notes"),
  },
  (t) => [uniqueIndex("cash_one_open").on(t.status).where(sql`status = 'open'`)],
);

/** Sangria (retirada) e suprimento (reforço de troco). */
export const cashMovements = pgTable("cash_movements", {
  id: uuid("id").primaryKey(),
  registerId: uuid("register_id")
    .notNull()
    .references(() => cashRegisters.id),
  type: text("type", { enum: ["withdrawal", "deposit"] }).notNull(),
  amount: integer("amount").notNull(),
  reason: text("reason"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

// ───────────────────────── Venda balcão ─────────────────────────

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey(),
    customerId: uuid("customer_id").references(() => customers.id),
    status: text("status", { enum: ["closed", "canceled"] }).notNull().default("closed"),
    subtotal: money("subtotal"),
    discount: money("discount"),
    total: money("total"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id),
    canceledBy: uuid("canceled_by").references(() => users.id),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("sales_created_idx").on(t.createdAt)],
);

export const saleItems = pgTable("sale_items", {
  id: uuid("id").primaryKey(),
  saleId: uuid("sale_id")
    .notNull()
    .references(() => sales.id),
  productId: uuid("product_id").references(() => products.id),
  name: text("name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  unitCost: integer("unit_cost").notNull().default(0),
  quantity: integer("quantity").notNull().default(1),
});

// ───────────────────────── Conta do cliente ─────────────────────────

/** Extrato: toda mudança no saldo do cliente. Positivo = crédito, negativo = débito. */
export const customerLedger = pgTable(
  "customer_ledger",
  {
    id: id(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    type: text("type", { enum: ["session", "sale", "payment", "adjustment", "cancel"] }).notNull(),
    description: text("description").notNull(),
    sessionId: uuid("session_id").references(() => sessions.id),
    saleId: uuid("sale_id").references(() => sales.id),
    paymentId: uuid("payment_id"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("ledger_customer_idx").on(t.customerId, t.createdAt)],
);

/** Quem fez o quê: descontos, tolerância, extra não cobrado, cancelamentos... */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    data: jsonb("data"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

// ───────────────────────── Estoque ─────────────────────────

export const suppliers = pgTable("suppliers", {
  id: id(),
  name: text("name").notNull(),
  document: text("document"),
  phone: text("phone"),
  email: text("email"),
  contact: text("contact"),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Entrada de mercadoria (compra). */
export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey(),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    invoiceNumber: text("invoice_number"),
    /** Data da compra (AAAA-MM-DD). */
    date: text("date").notNull(),
    total: money("total"),
    notes: text("notes"),
    status: text("status", { enum: ["done", "canceled"] }).notNull().default("done"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("purchases_date_idx").on(t.date)],
);

export const purchaseItems = pgTable("purchase_items", {
  id: uuid("id").primaryKey(),
  purchaseId: uuid("purchase_id")
    .notNull()
    .references(() => purchases.id),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
  unitCost: integer("unit_cost").notNull(),
});

/** Toda entrada e saída de estoque, com o saldo depois. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    type: text("type", {
      enum: ["initial", "purchase", "session", "sale", "return", "adjust", "loss", "inventory", "cancel"],
    }).notNull(),
    /** Positivo = entrou, negativo = saiu. */
    quantity: integer("quantity").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    unitCost: integer("unit_cost"),
    reason: text("reason"),
    sessionId: uuid("session_id"),
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("stock_mov_product_idx").on(t.productId, t.createdAt)],
);

// ───────────────────────── Financeiro ─────────────────────────

export const financeCategories = pgTable("finance_categories", {
  id: id(),
  name: text("name").notNull(),
  type: text("type", { enum: ["expense", "income"] }).notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Contas a pagar (payable) e a receber (receivable). */
export const bills = pgTable(
  "bills",
  {
    id: id(),
    type: text("type", { enum: ["payable", "receivable"] }).notNull(),
    description: text("description").notNull(),
    categoryId: uuid("category_id").references(() => financeCategories.id),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    customerId: uuid("customer_id").references(() => customers.id),
    purchaseId: uuid("purchase_id").references(() => purchases.id),
    amount: integer("amount").notNull(),
    /** Vencimento (AAAA-MM-DD). */
    dueDate: text("due_date").notNull(),
    status: text("status", { enum: ["open", "paid", "canceled"] }).notNull().default("open"),
    paidDate: text("paid_date"),
    paidAmount: integer("paid_amount"),
    paymentMethod: text("payment_method"),
    /** Saiu/entrou pelo dinheiro do caixa (gera sangria/suprimento). */
    cashMovementId: uuid("cash_movement_id"),
    /** Parcelas / recorrência: mesmo grupo. */
    groupId: uuid("group_id"),
    installment: integer("installment"),
    installments: integer("installments"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id),
    paidBy: uuid("paid_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("bills_due_idx").on(t.type, t.status, t.dueDate)],
);
