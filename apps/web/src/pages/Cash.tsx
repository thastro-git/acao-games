import { formatMoney, PAYMENT_METHODS, type PaymentMethod } from "@acao/core";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownCircle, ArrowUpCircle, Lock, LockOpen, ShoppingCart, Wallet } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Empty, Field, Input, Modal, Money, MoneyInput, PageHeader, Spinner, Textarea } from "../components/ui";
import { get, post, uuid } from "../lib/api";
import { useAction, useCash } from "../lib/queries";
import { useAuth } from "../lib/session";
import type { CashDetail, CashRegister } from "../lib/types";
import { SaleModal } from "./SaleModal";

const dt = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function CashPage() {
  const { data, isLoading } = useCash();
  const { isManager } = useAuth();
  const [modal, setModal] = useState<null | "withdrawal" | "deposit" | "close" | "sale">(null);
  const [closedResult, setClosedResult] = useState<CashDetail | null>(null);

  if (isLoading || !data) return <Spinner />;

  return (
    <div>
      {!data.register ? (
        <OpenCash />
      ) : (
        <>
          <PageHeader
            title="Caixa aberto"
            subtitle={`Aberto ${dt(data.register.openedAt)} por ${data.register.openedByName ?? "—"}`}
            actions={
              <>
                <Button variant="secondary" onClick={() => setModal("sale")}>
                  <ShoppingCart className="size-4" /> Venda balcão
                </Button>
                <Button variant="secondary" onClick={() => setModal("deposit")}>
                  <ArrowDownCircle className="size-4" /> Suprimento
                </Button>
                <Button variant="secondary" onClick={() => setModal("withdrawal")}>
                  <ArrowUpCircle className="size-4" /> Sangria
                </Button>
                <Button variant="warning" onClick={() => setModal("close")}>
                  <Lock className="size-4" /> Fechar caixa
                </Button>
              </>
            }
          />
          <CashBody detail={data} />
        </>
      )}

      {isManager && <RegisterHistory />}

      {modal === "sale" && <SaleModal onClose={() => setModal(null)} />}
      {(modal === "withdrawal" || modal === "deposit") && <MovementModal type={modal} onClose={() => setModal(null)} />}
      {modal === "close" && (
        <CloseCash
          onClose={() => setModal(null)}
          onClosed={(r) => {
            setModal(null);
            setClosedResult(r);
          }}
        />
      )}
      {closedResult && <RegisterReport detail={closedResult} title="Caixa fechado" onClose={() => setClosedResult(null)} />}
    </div>
  );
}

function OpenCash() {
  const [amount, setAmount] = useState(0);
  const open = useAction(() => post("/api/cash/open", { openingAmount: amount }), "Caixa aberto");
  return (
    <div className="mx-auto mb-10 grid max-w-md gap-5 rounded-2xl border border-line bg-panel p-6 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-500/15 text-amber-300">
        <Lock className="size-7" />
      </div>
      <div>
        <h1 className="text-2xl font-bold">Caixa fechado</h1>
        <p className="text-muted">Abra o caixa para receber pagamentos em dinheiro, Pix ou cartão.</p>
      </div>
      <Field label="Troco inicial na gaveta" className="text-left">
        <MoneyInput autoFocus value={amount} onChange={setAmount} />
      </Field>
      <Button size="lg" variant="success" loading={open.isPending} onClick={() => open.mutate(undefined)}>
        <LockOpen className="size-5" /> Abrir caixa
      </Button>
    </div>
  );
}

function CashBody({ detail }: { detail: CashDetail }) {
  const { register: r, summary: s } = detail;
  const methods = Object.keys(PAYMENT_METHODS).filter((m) => m !== "account") as PaymentMethod[];
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Troco inicial" value={<Money value={r.openingAmount} />} />
        <Stat label="Recebido" value={<Money value={s.received} />} />
        <Stat label="Suprimentos / Sangrias" value={<span><Money value={s.deposits} /> / <Money value={s.withdrawals} /></span>} />
        <Stat
          label="Dinheiro na gaveta"
          value={s.expectedCash == null ? <span className="text-base text-muted">conferido no fechamento</span> : <Money value={s.expectedCash} />}
          highlight
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {methods.map((m) => (
          <Badge key={m}>
            {PAYMENT_METHODS[m]}: <Money value={s.byMethod[m] ?? 0} />
          </Badge>
        ))}
      </div>

      {detail.movements.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">Sangrias e suprimentos</h3>
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {detail.movements.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>
                  <span className="tabular text-muted">{hm(m.createdAt)}</span>{" "}
                  {m.type === "withdrawal" ? <Badge color="red">Sangria</Badge> : <Badge color="green">Suprimento</Badge>} {m.reason}
                  <span className="text-muted"> · {m.userName}</span>
                </span>
                <Money value={m.type === "withdrawal" ? -m.amount : m.amount} signed />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="mb-2 font-semibold">Recebimentos</h3>
        {detail.payments.length === 0 ? (
          <Empty>Nenhum recebimento ainda.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="bg-panel text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Hora</th>
                  <th className="px-3 py-2 font-medium">Origem</th>
                  <th className="px-3 py-2 font-medium">Forma</th>
                  <th className="px-3 py-2 font-medium">Atendente</th>
                  <th className="px-3 py-2 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {detail.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 tabular text-muted">{hm(p.createdAt)}</td>
                    <td className="px-3 py-2">
                      {p.origin}
                      {p.customerName && p.stage !== "account" && <span className="text-muted"> · {p.customerName}</span>}
                    </td>
                    <td className="px-3 py-2">{PAYMENT_METHODS[p.method]}</td>
                    <td className="px-3 py-2 text-muted">{p.userName}</td>
                    <td className="px-3 py-2 text-right">
                      <Money value={p.amount} signed={p.amount < 0} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: React.ReactNode; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${highlight ? "border-emerald-500/40 bg-emerald-500/5" : "border-line bg-panel"}`}>
      <div className="text-xs text-muted">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}

function MovementModal({ type, onClose }: { type: "withdrawal" | "deposit"; onClose: () => void }) {
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState("");
  const save = useAction(
    () => post("/api/cash/movements", { id: uuid(), type, amount, reason }),
    type === "withdrawal" ? "Sangria registrada" : "Suprimento registrado",
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={type === "withdrawal" ? "Sangria (retirar dinheiro)" : "Suprimento (colocar dinheiro)"}
      footer={
        <Button disabled={amount <= 0 || reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: onClose })}>
          Registrar
        </Button>
      }
    >
      <div className="grid gap-4">
        <Field label="Valor">
          <MoneyInput autoFocus value={amount} onChange={setAmount} />
        </Field>
        <Field label="Motivo">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={type === "withdrawal" ? "Ex.: depósito no banco, pagamento de fornecedor" : "Ex.: reforço de troco"}
          />
        </Field>
      </div>
    </Modal>
  );
}

function CloseCash({ onClose, onClosed }: { onClose: () => void; onClosed: (r: CashDetail) => void }) {
  const [counted, setCounted] = useState(0);
  const [notes, setNotes] = useState("");
  // O resultado é entregue dentro da própria ação: o aviso em tempo real de "caixa fechado"
  // pode chegar antes da resposta e redesenhar a tela.
  const close = useAction(async () => {
    const result = await post<CashDetail>("/api/cash/close", { countedCash: counted, notes: notes || null });
    onClosed(result);
    return result;
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Fechar caixa"
      footer={
        <Button variant="warning" loading={close.isPending} onClick={() => close.mutate(undefined)}>
          <Lock className="size-4" /> Fechar caixa
        </Button>
      }
    >
      <div className="grid gap-4">
        <p className="text-muted">Conte o dinheiro da gaveta (incluindo o troco inicial) e informe o total. Pix e cartão não entram na contagem.</p>
        <Field label="Dinheiro contado na gaveta">
          <MoneyInput autoFocus value={counted} onChange={setCounted} />
        </Field>
        <Field label="Observações">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function RegisterReport({ detail, title, onClose }: { detail: CashDetail; title: string; onClose: () => void }) {
  const r = detail.register;
  const diff = r.difference ?? 0;
  return (
    <Modal open onClose={onClose} size="xl" title={title}>
      <div className="grid gap-5">
        {r.status === "closed" && (
          <div
            className={`grid gap-1 rounded-2xl border p-4 text-center ${
              diff === 0 ? "border-emerald-500/40 bg-emerald-500/10" : diff > 0 ? "border-sky-500/40 bg-sky-500/10" : "border-red-500/40 bg-red-500/10"
            }`}
          >
            <div className="text-sm text-muted">
              Esperado {formatMoney(r.expectedCash ?? 0)} · Contado {formatMoney(r.countedCash ?? 0)}
            </div>
            <div className="text-3xl font-bold">
              {diff === 0 ? "Caixa conferido ✓" : diff > 0 ? `Sobra de ${formatMoney(diff)}` : `Falta de ${formatMoney(-diff)}`}
            </div>
            <div className="text-xs text-muted">
              {dt(r.openedAt)} ({r.openedByName}) → {r.closedAt ? dt(r.closedAt) : "…"} ({r.closedByName})
            </div>
            {r.notes && <div className="text-sm">{r.notes}</div>}
          </div>
        )}
        <CashBody detail={detail} />
      </div>
    </Modal>
  );
}

function RegisterHistory() {
  const { data } = useQuery({ queryKey: ["cash", "registers"], queryFn: () => get<CashRegister[]>("/api/cash/registers") });
  const [viewing, setViewing] = useState<string | null>(null);
  const { data: detail } = useQuery({
    queryKey: ["cash", "register", viewing],
    queryFn: () => get<CashDetail>(`/api/cash/registers/${viewing}`),
    enabled: !!viewing,
  });
  const closed = (data ?? []).filter((r) => r.status === "closed");
  if (closed.length === 0) return null;
  return (
    <section className="mt-10">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Wallet className="size-5" /> Caixas anteriores
      </h2>
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="bg-panel text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Abertura</th>
              <th className="px-4 py-3 font-medium">Fechamento</th>
              <th className="px-4 py-3 text-right font-medium">Recebido</th>
              <th className="px-4 py-3 text-right font-medium">Diferença</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {closed.map((r) => (
              <tr key={r.id} onClick={() => setViewing(r.id)} className="cursor-pointer hover:bg-panel-2">
                <td className="px-4 py-3">
                  {dt(r.openedAt)} <span className="text-muted">· {r.openedByName}</span>
                </td>
                <td className="px-4 py-3">
                  {r.closedAt ? dt(r.closedAt) : "—"} <span className="text-muted">· {r.closedByName}</span>
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={r.received ?? 0} />
                </td>
                <td className="px-4 py-3 text-right">
                  {r.difference === 0 ? <Badge color="green">ok</Badge> : <Money value={r.difference ?? 0} signed />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {viewing && detail && <RegisterReport detail={detail} title="Relatório do caixa" onClose={() => setViewing(null)} />}
    </section>
  );
}
