import { formatMoney, PAYMENT_METHODS, type PaymentMethod } from "@acao/core";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { uuid } from "../lib/api";
import { Button, Choice, Field, Money, MoneyInput, Select } from "./ui";

export interface PayLine {
  key: string;
  method: PaymentMethod;
  amount: number;
}

/**
 * Estado dos pagamentos de uma conta: começa com uma linha com o valor todo
 * e acompanha o total quando ele muda (desconto, tolerância...).
 */
export function usePayments(due: number, defaultMethod: PaymentMethod = "pix") {
  const [lines, setLines] = useState<PayLine[]>([{ key: uuid(), method: defaultMethod, amount: due }]);
  const [received, setReceived] = useState(0);

  useEffect(() => {
    setLines((cur) => (cur.length <= 1 ? [{ key: cur[0]?.key ?? uuid(), method: cur[0]?.method ?? defaultMethod, amount: due }] : cur));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due]);

  const paying = lines.reduce((s, l) => s + l.amount, 0);
  return {
    lines,
    setLines,
    received,
    setReceived,
    remaining: due - paying,
    usesAccount: lines.some((l) => l.method === "account" && l.amount !== 0),
    payload: () => lines.filter((l) => l.amount !== 0).map((l) => ({ id: uuid(), method: l.method, amount: l.amount })),
    reset: () => {
      setLines([{ key: uuid(), method: defaultMethod, amount: due }]);
      setReceived(0);
    },
  };
}

export type PaymentsState = ReturnType<typeof usePayments>;

export function PaymentPicker({
  due,
  state,
  hasCustomer,
  allowAccount = true,
}: {
  due: number;
  state: PaymentsState;
  hasCustomer: boolean;
  allowAccount?: boolean;
}) {
  const { lines, setLines, remaining, received, setReceived } = state;
  const methods = (Object.keys(PAYMENT_METHODS) as PaymentMethod[]).filter((m) => allowAccount || m !== "account");
  const cashLine = lines.find((l) => l.method === "cash" && l.amount > 0);
  const change = cashLine && received > cashLine.amount ? received - cashLine.amount : 0;

  if (due === 0) return null;

  return (
    <div className="grid gap-4">
      <Field label={due > 0 ? "Forma de pagamento" : "Devolução"}>
        <div className="grid gap-3">
          {lines.map((l, i) =>
            lines.length === 1 ? (
              <Choice
                key={l.key}
                value={l.method}
                onChange={(m) => setLines([{ ...l, method: m }])}
                options={methods.map((m) => ({
                  value: m,
                  label: m === "account" ? (due > 0 ? "Pendurar na conta" : "Crédito na conta") : PAYMENT_METHODS[m],
                  disabled: m === "account" && !hasCustomer,
                }))}
              />
            ) : (
              <div key={l.key} className="flex gap-2">
                <Select
                  value={l.method}
                  onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, method: e.target.value as PaymentMethod } : x)))}
                >
                  {methods.map((m) => (
                    <option key={m} value={m} disabled={m === "account" && !hasCustomer}>
                      {PAYMENT_METHODS[m]}
                    </option>
                  ))}
                </Select>
                <div className="w-40 shrink-0">
                  <MoneyInput
                    value={Math.abs(l.amount)}
                    onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: due < 0 ? -v : v } : x)))}
                  />
                </div>
                <Button variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remover">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ),
          )}
          {due > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => setLines([...lines, { key: uuid(), method: "cash", amount: remaining > 0 ? remaining : 0 }])}
            >
              <Plus className="size-4" /> Dividir pagamento
            </Button>
          )}
          {remaining !== 0 && (
            <p className="text-sm text-amber-300">
              {remaining > 0 ? `Faltam ${formatMoney(remaining)}` : `Passou ${formatMoney(-remaining)}`} para fechar o valor.
            </p>
          )}
          {allowAccount && !hasCustomer && <p className="text-xs text-muted">Pendurar na conta só com cliente cadastrado.</p>}
        </div>
      </Field>

      {cashLine && (
        <div className="grid grid-cols-2 items-end gap-3 rounded-xl border border-line p-3">
          <Field label="Valor recebido em dinheiro">
            <MoneyInput value={received} onChange={setReceived} />
          </Field>
          <div className="pb-2 text-right">
            <div className="text-sm text-muted">Troco</div>
            <Money value={change} className="text-2xl font-bold text-sky-300" />
          </div>
        </div>
      )}
    </div>
  );
}
