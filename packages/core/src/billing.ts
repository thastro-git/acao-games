/**
 * Regras de cobrança da Ação Games.
 *
 * Todos os valores monetários são inteiros em CENTAVOS.
 * Este arquivo é usado pelo servidor e pelo app (inclusive offline),
 * então o cálculo é sempre o mesmo nos dois lados.
 */

/** Tamanho do bloco mínimo de cobrança, em minutos. */
export const BLOCK_MINUTES = 30;

export type SessionMode = "open" | "fixed";
export type AddonChargeType = "fixed" | "hourly";

/** Minutos inteiros entre início e fim (segundos são descartados). */
export function elapsedMinutes(startedAt: Date | number, endedAt: Date | number): number {
  const start = typeof startedAt === "number" ? startedAt : startedAt.getTime();
  const end = typeof endedAt === "number" ? endedAt : endedAt.getTime();
  return Math.max(0, Math.floor((end - start) / 60_000));
}

/**
 * Quantos minutos podem ser perdoados pela tolerância.
 * Só vale quando o tempo passou de um bloco de 30 min por no máximo
 * `toleranceMinutes` (ex.: 1h03 com tolerância de 5 → perdoa 3 min).
 * Retorna 0 quando não há tolerância aplicável.
 */
export function toleranceExcess(minutes: number, toleranceMinutes: number): number {
  if (toleranceMinutes <= 0 || minutes <= BLOCK_MINUTES) return 0;
  const excess = minutes % BLOCK_MINUTES;
  return excess > 0 && excess <= toleranceMinutes ? excess : 0;
}

export interface BillableInput {
  mode: SessionMode;
  elapsedMinutes: number;
  /** Tempo contratado (modo "fixed"). */
  plannedMinutes?: number | null;
  /** No modo "fixed": cobrar o tempo que passou do contratado. */
  chargeExtra?: boolean;
  /** Atendente aceitou a tolerância. */
  applyTolerance?: boolean;
  toleranceMinutes?: number;
}

/** Minutos que entram na cobrança, antes de arredondar em blocos. */
export function billableMinutes(input: BillableInput): number {
  const planned = input.plannedMinutes ?? 0;
  let minutes =
    input.mode === "fixed"
      ? input.chargeExtra
        ? Math.max(planned, input.elapsedMinutes)
        : planned
      : input.elapsedMinutes;
  if (input.applyTolerance) minutes -= toleranceExcess(minutes, input.toleranceMinutes ?? 0);
  return Math.max(0, minutes);
}

/**
 * Valor do tempo de jogo.
 * Cada hora cheia custa `priceHour`; o que sobra até 30 min custa `price30`
 * e acima de 30 min vira mais uma hora. Mínimo: um bloco de 30 min.
 *   20 min → price30
 *   73 min → priceHour + price30
 *   100 min → 2 × priceHour
 */
export function timeCharge(minutes: number, price30: number, priceHour: number): number {
  const m = Math.max(1, minutes);
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  const restCharge = rest === 0 ? 0 : rest <= BLOCK_MINUTES ? price30 : priceHour;
  return hours * priceHour + restCharge;
}

/**
 * Valor de um adicional cobrado por hora (controle extra, headset...).
 * O resto de até 30 min é cobrado pela hora cheia por padrão,
 * ou pela metade se `proportional` estiver marcado.
 */
export function hourlyAddonCharge(minutes: number, pricePerHour: number, proportional: boolean): number {
  const m = Math.max(1, minutes);
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  const half = Math.round(pricePerHour / 2);
  const restCharge = rest === 0 ? 0 : rest <= BLOCK_MINUTES && proportional ? half : pricePerHour;
  return hours * pricePerHour + restCharge;
}

export interface AddonLine {
  chargeType: AddonChargeType;
  /** Valor fixo, ou valor por hora. */
  unitPrice: number;
  quantity: number;
  /** Só para "hourly": cobrar metade quando o resto for até 30 min. */
  proportional: boolean;
  /** Minutos após o início da sessão em que o adicional foi incluído. */
  addedAfterMinutes?: number;
}

export function addonCharge(addon: AddonLine, sessionBilledMinutes: number): number {
  if (addon.chargeType === "fixed") return addon.unitPrice * addon.quantity;
  const minutes = Math.max(1, sessionBilledMinutes - (addon.addedAfterMinutes ?? 0));
  return hourlyAddonCharge(minutes, addon.unitPrice, addon.proportional) * addon.quantity;
}

export interface ItemLine {
  unitPrice: number;
  quantity: number;
}

export interface SessionBillInput extends BillableInput {
  price30: number;
  priceHour: number;
  addons?: AddonLine[];
  items?: ItemLine[];
  discount?: number;
  /** Total já pago (ex.: pagamento antecipado na abertura). */
  paid?: number;
}

export interface SessionBill {
  elapsedMinutes: number;
  billedMinutes: number;
  /** Minutos além do contratado (modo "fixed"). */
  extraMinutes: number;
  /** Minutos que a tolerância perdoaria se aceita (0 = não se aplica). */
  toleranceAvailable: number;
  timeTotal: number;
  addonsTotal: number;
  itemsTotal: number;
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  /** Quanto falta pagar (negativo = troco / crédito). */
  due: number;
}

export function computeBill(input: SessionBillInput): SessionBill {
  const withoutTolerance = billableMinutes({ ...input, applyTolerance: false });
  const toleranceAvailable = toleranceExcess(withoutTolerance, input.toleranceMinutes ?? 0);
  const billedMinutes = billableMinutes(input);
  const planned = input.plannedMinutes ?? 0;
  const extraMinutes = input.mode === "fixed" ? Math.max(0, input.elapsedMinutes - planned) : 0;

  const timeTotal = timeCharge(billedMinutes, input.price30, input.priceHour);
  const addonsTotal = (input.addons ?? []).reduce((sum, a) => sum + addonCharge(a, billedMinutes), 0);
  const itemsTotal = (input.items ?? []).reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  const subtotal = timeTotal + addonsTotal + itemsTotal;
  const discount = Math.min(Math.max(0, input.discount ?? 0), subtotal);
  const total = subtotal - discount;
  const paid = input.paid ?? 0;

  return {
    elapsedMinutes: input.elapsedMinutes,
    billedMinutes,
    extraMinutes,
    toleranceAvailable,
    timeTotal,
    addonsTotal,
    itemsTotal,
    subtotal,
    discount,
    total,
    paid,
    due: total - paid,
  };
}

/** Valor a cobrar antecipado na abertura de uma sessão de tempo definido. */
export function prepayQuote(input: {
  plannedMinutes: number;
  price30: number;
  priceHour: number;
  addons?: AddonLine[];
}): number {
  return computeBill({
    mode: "fixed",
    elapsedMinutes: input.plannedMinutes,
    plannedMinutes: input.plannedMinutes,
    price30: input.price30,
    priceHour: input.priceHour,
    addons: input.addons,
  }).total;
}
