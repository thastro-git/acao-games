import { computeBill, elapsedMinutes, formatMinutes, formatMoney, PAYMENT_METHODS, type PaymentMethod } from "@acao/core";
import { Plus, Receipt, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Checkbox, Choice, Field, Modal, Money, MoneyInput, Select } from "../components/ui";
import { post, uuid } from "../lib/api";
import { useAction } from "../lib/queries";
import type { Session, Settings } from "../lib/types";

interface PayLine {
  key: string;
  method: PaymentMethod;
  amount: number;
}

export function CloseModal({
  session,
  settings,
  now,
  onClose,
  onDone,
}: {
  session: Session | null;
  settings: Settings;
  now: number;
  onClose: () => void;
  onDone: () => void;
}) {
  // O horário de saída é congelado quando a tela abre: o valor não muda enquanto o atendente confere.
  const [endedAt, setEndedAt] = useState(now);
  const [chargeExtra, setChargeExtra] = useState(false);
  const [applyTolerance, setApplyTolerance] = useState(false);
  const [discount, setDiscount] = useState(0);
  const [lines, setLines] = useState<PayLine[]>([]);
  const [received, setReceived] = useState(0);

  useEffect(() => {
    if (!session) return;
    setEndedAt(now);
    setChargeExtra(false);
    setApplyTolerance(false);
    setDiscount(0);
    setLines([]);
    setReceived(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  const bill = useMemo(() => {
    if (!session) return null;
    return computeBill({
      mode: session.mode,
      elapsedMinutes: elapsedMinutes(new Date(session.startedAt), endedAt),
      plannedMinutes: session.plannedMinutes,
      chargeExtra,
      applyTolerance,
      toleranceMinutes: settings.toleranceMinutes,
      price30: session.price30,
      priceHour: session.priceHour,
      addons: session.addons,
      items: session.items,
      discount,
      paid: session.payments.reduce((s, p) => s + p.amount, 0),
    });
  }, [session, endedAt, chargeExtra, applyTolerance, discount, settings.toleranceMinutes]);

  // Uma linha de pagamento com o valor todo, ajustada quando o total muda.
  useEffect(() => {
    if (!bill) return;
    setLines((cur) => {
      if (cur.length <= 1) return [{ key: cur[0]?.key ?? uuid(), method: cur[0]?.method ?? "pix", amount: bill.due }];
      return cur;
    });
  }, [bill?.due]);

  const close = useAction(
    () =>
      post(`/api/sessions/${session!.id}/close`, {
        endedAt,
        chargeExtra,
        applyTolerance,
        discount,
        payments: lines.filter((l) => l.amount !== 0).map((l) => ({ id: uuid(), method: l.method, amount: l.amount })),
      }),
    "Conta fechada",
  );

  if (!session || !bill) return null;

  const paying = lines.reduce((s, l) => s + l.amount, 0);
  const remaining = bill.due - paying;
  const cashLine = lines.find((l) => l.method === "cash" && l.amount > 0);
  const change = cashLine && received > cashLine.amount ? received - cashLine.amount : 0;
  const hasAccount = !!session.customerId;
  const accountMisuse = lines.some((l) => l.method === "account" && l.amount !== 0) && !hasAccount;

  const row = (label: string, value: React.ReactNode, muted = false) => (
    <div className={`flex items-center justify-between py-1.5 ${muted ? "text-muted" : ""}`}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          <Receipt className="size-5" /> Fechar conta · {session.stationName}
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button
            variant="success"
            size="lg"
            loading={close.isPending}
            disabled={remaining !== 0 || accountMisuse}
            onClick={() =>
              close.mutate(undefined, {
                onSuccess: () => {
                  onClose();
                  onDone();
                },
              })
            }
          >
            Confirmar {formatMoney(bill.due)}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="rounded-xl border border-line bg-panel-2/50 p-4">
          {row("Cliente", session.customerName ?? session.nickname ?? "Indefinido", true)}
          {row("Tempo usado", formatMinutes(bill.elapsedMinutes))}
          {session.mode === "fixed" && row("Tempo contratado", formatMinutes(session.plannedMinutes ?? 0), true)}
          {row("Tempo cobrado", formatMinutes(bill.billedMinutes))}
        </div>

        {session.mode === "fixed" && bill.extraMinutes > 0 && (
          <Checkbox
            checked={chargeExtra}
            onChange={setChargeExtra}
            label={`Cobrar tempo extra (${formatMinutes(bill.extraMinutes)})`}
            hint="Passou do tempo contratado. Só é cobrado se marcado."
          />
        )}
        {bill.toleranceAvailable > 0 && (
          <Checkbox
            checked={applyTolerance}
            onChange={setApplyTolerance}
            label={`Aplicar tolerância (passou ${bill.toleranceAvailable} min do bloco)`}
            hint={`Tolerância máxima: ${settings.toleranceMinutes} min. Fica registrado quem aplicou.`}
          />
        )}

        <div className="rounded-xl border border-line p-4">
          {row("Tempo", <Money value={bill.timeTotal} />)}
          {bill.addonsTotal > 0 && row("Adicionais", <Money value={bill.addonsTotal} />)}
          {bill.itemsTotal > 0 && row("Consumo", <Money value={bill.itemsTotal} />)}
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span>Desconto</span>
            <div className="w-36">
              <MoneyInput value={discount} onChange={setDiscount} />
            </div>
          </div>
          <div className="my-2 border-t border-line" />
          {row("Total", <Money value={bill.total} className="font-semibold" />)}
          {bill.paid !== 0 && row("Já pago", <Money value={-bill.paid} />, true)}
          <div className="flex items-center justify-between pt-2">
            <span className="text-lg font-semibold">{bill.due >= 0 ? "A pagar" : "A devolver"}</span>
            <Money value={Math.abs(bill.due)} className={`text-3xl font-bold ${bill.due < 0 ? "text-amber-300" : "text-emerald-300"}`} />
          </div>
        </div>

        {bill.due !== 0 && (
          <Field label={bill.due > 0 ? "Forma de pagamento" : "Devolução"}>
            <div className="grid gap-3">
              {lines.map((l, i) => (
                <div key={l.key} className="grid gap-2 rounded-xl border border-line bg-panel-2/50 p-3">
                  {lines.length === 1 ? (
                    <Choice
                      value={l.method}
                      onChange={(m) => setLines([{ ...l, method: m }])}
                      options={(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => ({
                        value: m,
                        label: m === "account" ? (bill.due > 0 ? "Pendurar na conta" : "Crédito na conta") : PAYMENT_METHODS[m],
                        disabled: m === "account" && !hasAccount,
                      }))}
                    />
                  ) : (
                    <div className="flex gap-2">
                      <Select
                        value={l.method}
                        onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, method: e.target.value as PaymentMethod } : x)))}
                      >
                        {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
                          <option key={m} value={m} disabled={m === "account" && !hasAccount}>
                            {PAYMENT_METHODS[m]}
                          </option>
                        ))}
                      </Select>
                      <div className="w-40 shrink-0">
                        <MoneyInput
                          value={Math.abs(l.amount)}
                          onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: bill.due < 0 ? -v : v } : x)))}
                        />
                      </div>
                      <Button variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remover">
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {bill.due > 0 && (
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
              {!hasAccount && <p className="text-xs text-muted">Pendurar na conta só com cliente cadastrado.</p>}
            </div>
          </Field>
        )}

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
    </Modal>
  );
}
