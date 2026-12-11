import { describe, expect, it } from "vitest";
import {
  addonCharge,
  billableMinutes,
  computeBill,
  elapsedMinutes,
  hourlyAddonCharge,
  prepayQuote,
  timeCharge,
  toleranceExcess,
} from "./billing";
import { dueAlerts, sessionState } from "./alerts";
import { formatMinutes, parseMoney } from "./format";

const P30 = 1000; // R$10,00 por 30 min
const PH = 1800; // R$18,00 a hora (preço próprio, não 2×30)

const at = (hhmm: string) => new Date(`2026-12-11T${hhmm}:00-03:00`);

describe("tempo usado", () => {
  it("14:23 às 14:43 = 20 min", () => {
    expect(elapsedMinutes(at("14:23"), at("14:43"))).toBe(20);
  });
  it("15:12 às 16:25 = 73 min", () => {
    expect(elapsedMinutes(at("15:12"), at("16:25"))).toBe(73);
  });
});

describe("valor do tempo (blocos de 30 min)", () => {
  it("20 min cobra 30 min cheios", () => expect(timeCharge(20, P30, PH)).toBe(P30));
  it("0 min ainda cobra o bloco mínimo", () => expect(timeCharge(0, P30, PH)).toBe(P30));
  it("30 min = 1 bloco", () => expect(timeCharge(30, P30, PH)).toBe(P30));
  it("31 min = 1 hora (preço da hora)", () => expect(timeCharge(31, P30, PH)).toBe(PH));
  it("60 min = 1 hora", () => expect(timeCharge(60, P30, PH)).toBe(PH));
  it("73 min = 1 hora + 30 min", () => expect(timeCharge(73, P30, PH)).toBe(PH + P30));
  it("90 min = 1 hora + 30 min", () => expect(timeCharge(90, P30, PH)).toBe(PH + P30));
  it("100 min = 2 horas", () => expect(timeCharge(100, P30, PH)).toBe(2 * PH));
  it("120 min = 2 horas", () => expect(timeCharge(120, P30, PH)).toBe(2 * PH));
});

describe("tolerância", () => {
  it("1h03 com tolerância 5 perdoa 3 min", () => expect(toleranceExcess(63, 5)).toBe(3));
  it("1h06 com tolerância 5 não perdoa", () => expect(toleranceExcess(66, 5)).toBe(0));
  it("nunca perdoa abaixo do primeiro bloco", () => expect(toleranceExcess(20, 5)).toBe(0));
  it("tolerância 0 desliga", () => expect(toleranceExcess(63, 0)).toBe(0));
  it("só aplica quando o atendente aceita", () => {
    const base = { mode: "open" as const, elapsedMinutes: 63, toleranceMinutes: 5 };
    expect(billableMinutes(base)).toBe(63);
    expect(billableMinutes({ ...base, applyTolerance: true })).toBe(60);
  });
});

describe("tempo definido", () => {
  const fixed = { mode: "fixed" as const, plannedMinutes: 60 };
  it("saiu antes: cobra o contratado", () =>
    expect(billableMinutes({ ...fixed, elapsedMinutes: 40 })).toBe(60));
  it("passou do tempo sem 'cobrar extra': cobra só o contratado", () =>
    expect(billableMinutes({ ...fixed, elapsedMinutes: 80 })).toBe(60));
  it("passou do tempo com 'cobrar extra': cobra tudo", () =>
    expect(billableMinutes({ ...fixed, elapsedMinutes: 80, chargeExtra: true })).toBe(80));
});

describe("adicionais", () => {
  it("valor fixo independe do tempo", () =>
    expect(addonCharge({ chargeType: "fixed", unitPrice: 500, quantity: 1, proportional: false }, 200)).toBe(500));
  it("por hora, 30 min: cobra a hora cheia por padrão", () =>
    expect(hourlyAddonCharge(30, 600, false)).toBe(600));
  it("por hora, 30 min proporcional: cobra metade", () => expect(hourlyAddonCharge(30, 600, true)).toBe(300));
  it("por hora, 73 min proporcional: 1h + meia", () => expect(hourlyAddonCharge(73, 600, true)).toBe(900));
  it("por hora, 73 min padrão: 2 horas", () => expect(hourlyAddonCharge(73, 600, false)).toBe(1200));
  it("quantidade multiplica (2 controles)", () =>
    expect(addonCharge({ chargeType: "hourly", unitPrice: 600, quantity: 2, proportional: false }, 60)).toBe(1200));
  it("incluído no meio da sessão conta só a partir dali", () =>
    expect(
      addonCharge({ chargeType: "hourly", unitPrice: 600, quantity: 1, proportional: true, addedAfterMinutes: 60 }, 90),
    ).toBe(300));
});

describe("conta completa", () => {
  it("soma tempo + adicionais + consumo, desconta o que já foi pago", () => {
    const bill = computeBill({
      mode: "fixed",
      plannedMinutes: 60,
      elapsedMinutes: 75,
      chargeExtra: true,
      price30: P30,
      priceHour: PH,
      addons: [{ chargeType: "hourly", unitPrice: 600, quantity: 1, proportional: false }],
      items: [{ unitPrice: 700, quantity: 2 }],
      paid: PH,
    });
    expect(bill.billedMinutes).toBe(75);
    expect(bill.extraMinutes).toBe(15);
    expect(bill.timeTotal).toBe(PH + P30);
    expect(bill.addonsTotal).toBe(1200);
    expect(bill.itemsTotal).toBe(1400);
    expect(bill.total).toBe(PH + P30 + 1200 + 1400);
    expect(bill.due).toBe(P30 + 1200 + 1400);
  });
  it("informa tolerância disponível", () => {
    const bill = computeBill({ mode: "open", elapsedMinutes: 62, toleranceMinutes: 5, price30: P30, priceHour: PH });
    expect(bill.toleranceAvailable).toBe(2);
    expect(bill.timeTotal).toBe(PH + P30);
  });
  it("desconto não passa do subtotal", () => {
    const bill = computeBill({ mode: "open", elapsedMinutes: 10, price30: P30, priceHour: PH, discount: 99999 });
    expect(bill.total).toBe(0);
  });
  it("valor antecipado de 1h", () => expect(prepayQuote({ plannedMinutes: 60, price30: P30, priceHour: PH })).toBe(PH));
});

describe("alertas", () => {
  const start = at("14:00").getTime();
  const s = { id: "s1", mode: "fixed", startedAt: start, plannedMinutes: 60 };
  const min = (m: number) => start + m * 60_000;

  it("nada antes dos 58 min", () => expect(dueAlerts(s, min(57))).toHaveLength(0));
  it("aviso 2 min antes", () => expect(dueAlerts(s, min(58)).map((a) => a.kind)).toEqual(["warning"]));
  it("aviso no fim", () => expect(dueAlerts(s, min(60)).map((a) => a.kind)).toEqual(["warning", "end"]));
  it("extra a cada 15 min", () => {
    const kinds = dueAlerts(s, min(91)).map((a) => a.kind);
    expect(kinds).toEqual(["warning", "end", "extra", "extra"]);
  });
  it("tempo aberto não alerta", () => expect(dueAlerts({ ...s, mode: "open" }, min(500))).toHaveLength(0));
  it("estado visual", () => {
    expect(sessionState(s, min(10))).toBe("running");
    expect(sessionState(s, min(59))).toBe("ending");
    expect(sessionState(s, min(61))).toBe("overtime");
    expect(sessionState(null, min(1))).toBe("free");
  });
});

describe("formatação", () => {
  it("minutos", () => {
    expect(formatMinutes(73)).toBe("1h13");
    expect(formatMinutes(20)).toBe("20min");
  });
  it("dinheiro", () => {
    expect(parseMoney("12,50")).toBe(1250);
    expect(parseMoney("1.234,56")).toBe(123456);
    expect(parseMoney("18")).toBe(1800);
  });
});
