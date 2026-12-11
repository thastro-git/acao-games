import { computeBill, elapsedMinutes, formatMinutes, formatMoney } from "@acao/core";
import { Receipt } from "lucide-react";
import { useMemo, useState } from "react";
import { PaymentPicker, usePayments } from "../components/PaymentPicker";
import { Button, Checkbox, Modal, Money, MoneyInput } from "../components/ui";
import { post } from "../lib/api";
import { useAction } from "../lib/queries";
import type { Session, Settings } from "../lib/types";

export function CloseModal({
  session,
  settings,
  now,
  onClose,
  onDone,
}: {
  session: Session;
  settings: Settings;
  now: number;
  onClose: () => void;
  onDone: () => void;
}) {
  // O horário de saída é congelado quando a tela abre: o valor não muda enquanto o atendente confere.
  const [endedAt] = useState(now);
  const [chargeExtra, setChargeExtra] = useState(false);
  const [applyTolerance, setApplyTolerance] = useState(false);
  const [discount, setDiscount] = useState(0);

  const bill = useMemo(
    () =>
      computeBill({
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
      }),
    [session, endedAt, chargeExtra, applyTolerance, discount, settings.toleranceMinutes],
  );

  const pay = usePayments(bill.due);
  const hasCustomer = !!session.customerId;

  const close = useAction(
    () =>
      post(`/api/sessions/${session.id}/close`, {
        endedAt,
        chargeExtra,
        applyTolerance,
        discount,
        payments: pay.payload(),
      }),
    "Conta fechada",
  );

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
            disabled={pay.remaining !== 0 || (pay.usesAccount && !hasCustomer)}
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

        <PaymentPicker due={bill.due} state={pay} hasCustomer={hasCustomer} />
      </div>
    </Modal>
  );
}
