import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney } from "@acao/core";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Pencil, Plus, Printer, RotateCcw, X } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { BarChart, ChartOrTable, Legend, SERIES, compactMoney } from "../../components/charts";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Choice,
  Empty,
  Field,
  Input,
  Modal,
  Money,
  MoneyInput,
  PageHeader,
  Select,
  Spinner,
  Stat,
  Tabs,
  Textarea,
  cn,
} from "../../components/ui";
import { get, post, put } from "../../lib/api";
import { addMonthsISO, csvMoney, downloadCsv, fmtDate, fmtMonth, monthEnd, monthStart, todayBR } from "../../lib/dates";
import { BILL_METHODS, METHOD_LABEL, type BillMethod } from "../../lib/labels";
import { useCustomers } from "../../lib/queries";
import type { Bill, CashFlow, FinanceCategory, FinanceSummary, MonthResult, Supplier } from "../../lib/types";

type Tab = "payable" | "receivable" | "cashflow" | "result";

export function FinancePage() {
  const [tab, setTab] = useState<Tab>("payable");
  const { data: summary } = useQuery({ queryKey: ["finance", "summary"], queryFn: () => get<FinanceSummary>("/api/finance/summary") });
  return (
    <div>
      <PageHeader title="Financeiro" subtitle="Contas a pagar e a receber, fluxo de caixa e resultado do mês." />
      {summary && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="A pagar vencidas"
            value={formatMoney(summary.payableOverdue)}
            tone={summary.payableOverdue ? "red" : undefined}
            icon={summary.payableOverdue ? <AlertTriangle className="size-4 text-red-400" /> : undefined}
            hint={summary.payableOverdue ? "Atenção: já passaram do vencimento" : "Nada vencido"}
          />
          <Stat
            label="A pagar hoje e próximos 7 dias"
            value={formatMoney(summary.payableToday + summary.payableNext7)}
            tone={summary.payableToday ? "amber" : undefined}
            hint={`Hoje: ${formatMoney(summary.payableToday)}`}
          />
          <Stat label="Total a pagar em aberto" value={formatMoney(summary.payableOpen)} />
          <Stat
            label="A receber"
            value={formatMoney(summary.receivableOpen + summary.customersDebt)}
            hint={`Contas: ${formatMoney(summary.receivableOpen)} · Fiado de clientes: ${formatMoney(summary.customersDebt)}`}
          />
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "payable", label: "Contas a pagar" },
          { value: "receivable", label: "Contas a receber" },
          { value: "cashflow", label: "Fluxo de caixa" },
          { value: "result", label: "Resultado do mês" },
        ]}
      />
      {tab === "payable" && <BillsTab key="p" type="payable" />}
      {tab === "receivable" && <BillsTab key="r" type="receivable" />}
      {tab === "cashflow" && <CashFlowTab />}
      {tab === "result" && <ResultTab />}
    </div>
  );
}

// ───────────────────────── Contas ─────────────────────────

type StatusFilter = "open" | "overdue" | "paid" | "canceled" | "all";

function MonthNav({ month, onChange, allowAll, all, onAll }: { month: string; onChange: (m: string) => void; allowAll?: boolean; all?: boolean; onAll?: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="secondary" size="sm" aria-label="Mês anterior" onClick={() => onChange(addMonthsISO(`${month}-01`, -1).slice(0, 7))} disabled={all}>
        <ChevronLeft className="size-4" />
      </Button>
      <span className={cn("min-w-36 text-center text-sm font-medium", all && "text-muted")}>{fmtMonth(month)}</span>
      <Button variant="secondary" size="sm" aria-label="Próximo mês" onClick={() => onChange(addMonthsISO(`${month}-01`, 1).slice(0, 7))} disabled={all}>
        <ChevronRight className="size-4" />
      </Button>
      {allowAll && (
        <label className="ml-2 flex cursor-pointer items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={all} onChange={(e) => onAll?.(e.target.checked)} className="size-4 accent-violet-500" />
          Todos os meses
        </label>
      )}
    </div>
  );
}

function BillStatus({ b }: { b: Bill }) {
  if (b.status === "paid") return <Badge color="green">paga {b.paidDate ? fmtDate(b.paidDate, true) : ""}</Badge>;
  if (b.status === "canceled") return <Badge>cancelada</Badge>;
  if (b.overdue)
    return (
      <Badge color="red">
        <AlertTriangle className="size-3" /> vencida
      </Badge>
    );
  if (b.dueDate === todayBR()) return <Badge color="amber">vence hoje</Badge>;
  return <Badge color="blue">em aberto</Badge>;
}

function BillsTab({ type }: { type: "payable" | "receivable" }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<StatusFilter>("open");
  const [month, setMonth] = useState(todayBR().slice(0, 7));
  const [allMonths, setAllMonths] = useState(true);
  const [editing, setEditing] = useState<Bill | "new" | null>(null);
  const [paying, setPaying] = useState<Bill | null>(null);
  const [canceling, setCanceling] = useState<Bill | null>(null);

  const params = new URLSearchParams({ type });
  if (status !== "all") params.set("status", status);
  if (!allMonths) {
    params.set("from", monthStart(`${month}-01`));
    params.set("to", monthEnd(`${month}-01`));
  }
  const { data = [], isLoading } = useQuery({ queryKey: ["finance", "bills", params.toString()], queryFn: () => get<Bill[]>(`/api/bills?${params}`) });
  const total = data.filter((b) => b.status !== "canceled").reduce((s, b) => s + (b.status === "paid" ? (b.paidAmount ?? b.amount) : b.amount), 0);
  const word = type === "payable" ? "pagar" : "receber";

  async function reopen(b: Bill) {
    if (!confirm(`Estornar a baixa de "${b.description}"? A conta volta para em aberto.`)) return;
    try {
      await post(`/api/bills/${b.id}/reopen`, {});
      toast.success("Baixa estornada");
      qc.invalidateQueries();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function exportCsv() {
    downloadCsv(`contas-a-${word}.csv`, [
      ["Vencimento", "Descrição", "Categoria", type === "payable" ? "Fornecedor" : "Cliente", "Valor", "Situação", "Pago em", "Valor pago", "Forma"],
      ...data.map((b) => [
        fmtDate(b.dueDate),
        b.description,
        b.categoryName ?? "",
        (type === "payable" ? b.supplierName : b.customerName) ?? "",
        csvMoney(b.amount),
        b.status === "paid" ? "paga" : b.status === "canceled" ? "cancelada" : b.overdue ? "vencida" : "em aberto",
        b.paidDate ? fmtDate(b.paidDate) : "",
        b.paidAmount != null ? csvMoney(b.paidAmount) : "",
        b.paymentMethod ? (METHOD_LABEL[b.paymentMethod] ?? b.paymentMethod) : "",
      ]),
    ]);
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Choice
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: "Em aberto" },
            { value: "overdue", label: "Vencidas" },
            { value: "paid", label: type === "payable" ? "Pagas" : "Recebidas" },
            { value: "canceled", label: "Canceladas" },
            { value: "all", label: "Todas" },
          ]}
        />
        <MonthNav month={month} onChange={setMonth} allowAll all={allMonths} onAll={setAllMonths} />
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={exportCsv} disabled={!data.length}>
            <Download className="size-4" /> CSV
          </Button>
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Nova conta a {word}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : !data.length ? (
        <Empty>Nenhuma conta {status === "overdue" ? "vencida" : "aqui"}.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Vencimento</th>
                <th className="px-4 py-3 font-medium">Descrição</th>
                <th className="px-4 py-3 text-right font-medium">Valor</th>
                <th className="px-4 py-3 font-medium">Situação</th>
                <th className="w-44" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((b) => (
                <tr key={b.id} className={cn("hover:bg-panel-2/50", b.status === "canceled" && "opacity-50")}>
                  <td className={cn("px-4 py-3 tabular whitespace-nowrap", b.overdue && "text-red-400")}>{fmtDate(b.dueDate)}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{b.description}</div>
                    <div className="text-xs text-muted">
                      {[b.categoryName, type === "payable" ? b.supplierName : b.customerName, b.purchaseId ? "compra de mercadoria" : null]
                        .filter(Boolean)
                        .join(" · ") || "sem categoria"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                    <Money value={b.status === "paid" ? (b.paidAmount ?? b.amount) : b.amount} />
                    {b.status === "paid" && b.paymentMethod && <div className="text-xs font-normal text-muted">{METHOD_LABEL[b.paymentMethod] ?? b.paymentMethod}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <BillStatus b={b} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      {b.status === "open" && (
                        <>
                          <Button size="sm" variant="success" onClick={() => setPaying(b)}>
                            {type === "payable" ? "Pagar" : "Receber"}
                          </Button>
                          <IconAction title="Editar" onClick={() => setEditing(b)}>
                            <Pencil className="size-4" />
                          </IconAction>
                          <IconAction title="Cancelar conta" onClick={() => setCanceling(b)}>
                            <X className="size-4" />
                          </IconAction>
                        </>
                      )}
                      {b.status === "paid" && (
                        <Button size="sm" variant="ghost" onClick={() => reopen(b)}>
                          <RotateCcw className="size-4" /> Estornar
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-panel">
              <tr>
                <td className="px-4 py-3 font-medium" colSpan={2}>
                  {data.length} conta(s)
                </td>
                <td className="px-4 py-3 text-right font-bold">
                  <Money value={total} />
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {editing && <BillModal type={type} bill={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {paying && <PayModal bill={paying} onClose={() => setPaying(null)} />}
      {canceling && <CancelBillModal bill={canceling} onClose={() => setCanceling(null)} />}
    </div>
  );
}

function IconAction({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-slate-100"
    >
      {children}
    </button>
  );
}

function BillModal({ type, bill, onClose }: { type: "payable" | "receivable"; bill: Bill | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: categories = [] } = useQuery({ queryKey: ["catalog", "finance-categories"], queryFn: () => get<FinanceCategory[]>("/api/finance-categories") });
  const { data: suppliers = [] } = useQuery({ queryKey: ["catalog", "suppliers"], queryFn: () => get<Supplier[]>("/api/suppliers") });
  const { data: customers = [] } = useCustomers();
  const [f, setF] = useState({
    description: bill?.description ?? "",
    categoryId: bill?.categoryId ?? "",
    supplierId: bill?.supplierId ?? "",
    customerId: bill?.customerId ?? "",
    amount: bill?.amount ?? 0,
    dueDate: bill?.dueDate ?? todayBR(),
    split: "single" as "single" | "installments" | "recurring",
    count: 2,
    notes: bill?.notes ?? "",
    alreadyPaid: false,
    method: "pix" as BillMethod,
    fromCash: false,
  });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const cats = categories.filter((c) => c.active && c.type === (type === "payable" ? "expense" : "income"));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const common = {
        description: f.description,
        categoryId: f.categoryId || null,
        supplierId: type === "payable" ? f.supplierId || null : null,
        customerId: type === "receivable" ? f.customerId || null : null,
        amount: f.amount,
        notes: f.notes.trim() || null,
      };
      if (bill) await put(`/api/bills/${bill.id}`, { ...common, dueDate: f.dueDate });
      else
        await post("/api/bills", {
          ...common,
          type,
          firstDueDate: f.dueDate,
          split: f.split,
          count: f.split === "single" ? 1 : f.count,
          paid: f.alreadyPaid && f.split === "single" ? { paidDate: f.dueDate > todayBR() ? todayBR() : f.dueDate, method: f.method, fromCash: f.method === "cash" && f.fromCash } : null,
        });
      toast.success("Conta salva");
      qc.invalidateQueries();
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const per = f.split === "installments" ? Math.floor(f.amount / Math.max(1, f.count)) : f.amount;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={bill ? "Editar conta" : type === "payable" ? "Nova conta a pagar" : "Nova conta a receber"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="bill-form" loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="bill-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Descrição *" className="sm:col-span-2">
          <Input required minLength={2} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder={type === "payable" ? "Ex.: Conta de luz" : "Ex.: Festa de aniversário"} autoFocus />
        </Field>
        <Field label="Categoria" hint={cats.length ? undefined : "Cadastre em Cadastros › Categorias financeiras"}>
          <Select value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">— sem categoria —</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        {type === "payable" ? (
          <Field label="Fornecedor">
            <Select value={f.supplierId} onChange={(e) => set("supplierId", e.target.value)}>
              <option value="">—</option>
              {suppliers
                .filter((s) => s.active || s.id === f.supplierId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
        ) : (
          <Field label="Cliente">
            <Select value={f.customerId} onChange={(e) => set("customerId", e.target.value)}>
              <option value="">—</option>
              {customers
                .filter((c) => c.active || c.id === f.customerId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Field label={f.split === "installments" ? "Valor total *" : "Valor *"}>
          <MoneyInput value={f.amount} onChange={(v) => set("amount", v)} />
        </Field>
        <Field label={bill || f.split === "single" ? "Vencimento" : "1º vencimento"}>
          <Input type="date" required value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
        </Field>
        {!bill && (
          <div className="grid gap-3 sm:col-span-2">
            <Choice
              value={f.split}
              onChange={(v) => set("split", v)}
              options={[
                { value: "single", label: "Única" },
                { value: "installments", label: "Parcelada" },
                { value: "recurring", label: "Repete todo mês" },
              ]}
            />
            {f.split !== "single" && (
              <div className="flex flex-wrap items-end gap-3">
                <Field label={f.split === "installments" ? "Número de parcelas" : "Quantos meses"}>
                  <Input type="number" min={2} max={120} value={f.count} onChange={(e) => set("count", Math.min(120, Math.max(2, Math.floor(Number(e.target.value) || 2))))} className="w-28" />
                </Field>
                <p className="pb-2 text-sm text-muted">
                  {f.count}× de <strong className="text-slate-200">{formatMoney(per)}</strong>, vencendo todo dia {Number(f.dueDate.slice(8, 10))}
                  {f.split === "recurring" && ` · total ${formatMoney(per * f.count)}`}
                </p>
              </div>
            )}
          </div>
        )}
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
        {!bill && f.split === "single" && (
          <div className="grid gap-3 sm:col-span-2">
            <Checkbox checked={f.alreadyPaid} onChange={(v) => set("alreadyPaid", v)} label={type === "payable" ? "Já está paga" : "Já recebi"} hint="Lança já com a baixa." />
            {f.alreadyPaid && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Forma">
                  <Select value={f.method} onChange={(e) => set("method", e.target.value as BillMethod)}>
                    {Object.entries(BILL_METHODS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Field>
                {f.method === "cash" && (
                  <div className="self-end">
                    <Checkbox
                      checked={f.fromCash}
                      onChange={(v) => set("fromCash", v)}
                      label={type === "payable" ? "Saiu do caixa" : "Entrou no caixa"}
                      hint={type === "payable" ? "Lança uma sangria no caixa aberto." : "Lança um suprimento no caixa aberto."}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

function PayModal({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const qc = useQueryClient();
  const [paidDate, setPaidDate] = useState(todayBR());
  const [amount, setAmount] = useState(bill.amount);
  const [method, setMethod] = useState<BillMethod>("pix");
  const [fromCash, setFromCash] = useState(false);
  const [saving, setSaving] = useState(false);
  const payable = bill.type === "payable";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await post(`/api/bills/${bill.id}/pay`, { paidDate, paidAmount: amount, method, fromCash: method === "cash" && fromCash });
      toast.success(payable ? "Conta paga" : "Recebimento lançado");
      qc.invalidateQueries();
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${payable ? "Pagar" : "Receber"}: ${bill.description}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="pay-form" variant="success" loading={saving}>
            Confirmar {payable ? "pagamento" : "recebimento"}
          </Button>
        </>
      }
    >
      <form id="pay-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <p className="text-sm text-muted sm:col-span-2">
          Vencimento {fmtDate(bill.dueDate)} · valor original <strong className="text-slate-200">{formatMoney(bill.amount)}</strong>
        </p>
        <Field label={payable ? "Data do pagamento" : "Data do recebimento"}>
          <Input type="date" required value={paidDate} max={todayBR()} onChange={(e) => setPaidDate(e.target.value)} />
        </Field>
        <Field label="Valor" hint={amount !== bill.amount ? (amount > bill.amount ? "Com juros/multa" : "Com desconto") : undefined}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Forma" className="sm:col-span-2">
          <Choice value={method} onChange={setMethod} options={Object.entries(BILL_METHODS).map(([k, v]) => ({ value: k as BillMethod, label: v }))} />
        </Field>
        {method === "cash" && (
          <div className="sm:col-span-2">
            <Checkbox
              checked={fromCash}
              onChange={setFromCash}
              label={payable ? "Usar dinheiro do caixa" : "Colocar o dinheiro no caixa"}
              hint={payable ? "Lança uma sangria no caixa aberto, para o fechamento bater." : "Lança um suprimento no caixa aberto."}
            />
          </div>
        )}
      </form>
    </Modal>
  );
}

function CancelBillModal({ bill, onClose }: { bill: Bill; onClose: () => void }) {
  const qc = useQueryClient();
  const [all, setAll] = useState(false);
  const [saving, setSaving] = useState(false);
  async function submit() {
    setSaving(true);
    try {
      const r = await post<{ count: number }>(`/api/bills/${bill.id}/cancel`, { all });
      toast.success(r.count > 1 ? `${r.count} contas canceladas` : "Conta cancelada");
      qc.invalidateQueries();
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Cancelar conta"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button variant="danger" loading={saving} onClick={submit}>
            Cancelar conta
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p>
          <strong>{bill.description}</strong> · vence {fmtDate(bill.dueDate)} · {formatMoney(bill.amount)}
        </p>
        {bill.groupId && (
          <Checkbox checked={all} onChange={setAll} label="Cancelar também as próximas" hint="Todas as parcelas/meses seguintes ainda em aberto." />
        )}
      </div>
    </Modal>
  );
}

// ───────────────────────── Fluxo de caixa ─────────────────────────

function CashFlowTab() {
  const [month, setMonth] = useState(todayBR().slice(0, 7));
  const from = monthStart(`${month}-01`);
  const to = monthEnd(`${month}-01`);
  const { data, isLoading } = useQuery({ queryKey: ["finance", "cashflow", from, to], queryFn: () => get<CashFlow>(`/api/finance/cashflow?from=${from}&to=${to}`) });

  // Um ponto por dia do mês, mesmo sem movimento.
  const days = useMemo(() => {
    if (!data) return [];
    const map = new Map(data.days.map((d) => [d.day, d]));
    const out = [];
    for (let d = from; d <= to; d = addDaysLocal(d, 1)) {
      const r = map.get(d);
      out.push({ day: d, in: (r?.sales ?? 0) + (r?.receivables ?? 0), out: r?.payables ?? 0, projIn: r?.projectedIn ?? 0, projOut: r?.projectedOut ?? 0 });
    }
    return out;
  }, [data, from, to]);

  const series = [
    { name: "Entradas", color: SERIES[0] },
    { name: "Saídas", color: SERIES[1] },
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} onChange={setMonth} />
        {data && (
          <Button
            variant="secondary"
            className="ml-auto"
            onClick={() =>
              downloadCsv(`fluxo-de-caixa-${month}.csv`, [
                ["Dia", "Entradas", "Saídas", "Saldo do dia", "Previsto entrar", "Previsto sair"],
                ...days.map((d) => [fmtDate(d.day), csvMoney(d.in), csvMoney(d.out), csvMoney(d.in - d.out), csvMoney(d.projIn), csvMoney(d.projOut)]),
              ])
            }
          >
            <Download className="size-4" /> CSV
          </Button>
        )}
      </div>
      {isLoading || !data ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Entradas" value={formatMoney(data.totals.sales + data.totals.receivables)} hint={`Vendas ${formatMoney(data.totals.sales)} · contas ${formatMoney(data.totals.receivables)}`} />
            <Stat label="Saídas (contas pagas)" value={formatMoney(data.totals.payables)} />
            <Stat label="Saldo do mês" value={formatMoney(data.totals.net)} tone={data.totals.net < 0 ? "red" : "green"} />
            <Stat
              label="Ainda previsto"
              value={formatMoney(data.totals.projectedIn - data.totals.projectedOut)}
              hint={`Entrar ${formatMoney(data.totals.projectedIn)} · sair ${formatMoney(data.totals.projectedOut)}`}
            />
          </div>
          <Card title="Entradas e saídas por dia" actions={<Legend series={series} />}>
            <ChartOrTable
              chart={
                <BarChart
                  data={days.map((d) => ({ label: d.day.slice(8), title: fmtDate(d.day), values: [d.in, -d.out] }))}
                  series={series}
                  format={(v) => formatMoney(Math.abs(v))}
                  axisFormat={(v) => compactMoney(Math.abs(v))}
                  footer={(d) => (
                    <div className="mt-1 flex justify-between gap-3 border-t border-line pt-1">
                      <span className="text-muted">Saldo do dia</span>
                      <span className="tabular text-slate-100">{formatMoney(d.values[0] + d.values[1])}</span>
                    </div>
                  )}
                />
              }
              table={
                <table className="w-full text-sm">
                  <thead className="text-left text-muted">
                    <tr>
                      <th className="py-1.5 font-medium">Dia</th>
                      <th className="py-1.5 text-right font-medium">Entradas</th>
                      <th className="py-1.5 text-right font-medium">Saídas</th>
                      <th className="py-1.5 text-right font-medium">Saldo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {days
                      .filter((d) => d.in || d.out)
                      .map((d) => (
                        <tr key={d.day}>
                          <td className="py-1.5 tabular">{fmtDate(d.day)}</td>
                          <td className="py-1.5 text-right tabular">{formatMoney(d.in)}</td>
                          <td className="py-1.5 text-right tabular">{formatMoney(d.out)}</td>
                          <td className={cn("py-1.5 text-right tabular", d.in - d.out < 0 && "text-red-400")}>{formatMoney(d.in - d.out)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              }
            />
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Recebido por forma de pagamento">
              {Object.keys(data.byMethod).length ? (
                <ul className="divide-y divide-line text-sm">
                  {Object.entries(data.byMethod)
                    .sort((a, b) => b[1] - a[1])
                    .map(([m, v]) => (
                      <li key={m} className="flex justify-between py-2">
                        <span>{METHOD_LABEL[m] ?? m}</span>
                        <Money value={v} />
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nada recebido no mês.</p>
              )}
            </Card>
            <Card title="Previsto (contas em aberto no mês)">
              {days.some((d) => d.projIn || d.projOut) ? (
                <ul className="divide-y divide-line text-sm">
                  {days
                    .filter((d) => d.projIn || d.projOut)
                    .map((d) => (
                      <li key={d.day} className="flex justify-between gap-3 py-2">
                        <span className="tabular">{fmtDate(d.day)}</span>
                        <span className="flex gap-4 tabular">
                          {d.projIn > 0 && <span className="text-emerald-400">+{formatMoney(d.projIn)}</span>}
                          {d.projOut > 0 && <span className="text-red-400">−{formatMoney(d.projOut)}</span>}
                        </span>
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nenhuma conta em aberto neste mês.</p>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function addDaysLocal(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ───────────────────────── Resultado do mês ─────────────────────────

function ResultTab() {
  const [month, setMonth] = useState(todayBR().slice(0, 7));
  const { data, isLoading } = useQuery({ queryKey: ["finance", "result", month], queryFn: () => get<MonthResult>(`/api/finance/result?month=${month}`) });

  const rows: { label: ReactNode; value: number; strong?: boolean; indent?: boolean; sign?: "-" | "+" ; tone?: boolean }[] = data
    ? [
        { label: "Tempo de jogo", value: data.gross.time, indent: true },
        { label: "Adicionais (controle, headset…)", value: data.gross.addons, indent: true },
        { label: "Consumo nas TVs", value: data.gross.consumption, indent: true },
        { label: "Vendas no balcão", value: data.gross.counter, indent: true },
        { label: "Descontos", value: -data.discounts, indent: true },
        { label: "Receita líquida", value: data.netRevenue, strong: true },
        { label: "Custo das mercadorias vendidas", value: -data.cost, indent: true },
        { label: "Lucro bruto", value: data.grossProfit, strong: true },
        ...Object.entries(data.expenses)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => ({ label: k, value: -v, indent: true })),
        { label: "Total de despesas", value: -data.expensesTotal, strong: true },
        ...Object.entries(data.otherIncome).map(([k, v]) => ({ label: `${k} (outras receitas)`, value: v, indent: true })),
        { label: "Resultado do mês", value: data.result, strong: true, tone: true },
      ]
    : [];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} onChange={setMonth} />
        <div className="ml-auto flex gap-2">
          <Button
            variant="secondary"
            disabled={!data}
            onClick={() => downloadCsv(`resultado-${month}.csv`, [["Linha", "Valor"], ...rows.map((r) => [String(r.label), csvMoney(r.value)])])}
          >
            <Download className="size-4" /> CSV
          </Button>
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer className="size-4" /> Imprimir
          </Button>
        </div>
      </div>
      {isLoading || !data ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Receita líquida" value={formatMoney(data.netRevenue)} hint={`${data.sessions} sessões · ${data.sales} vendas no balcão`} />
            <Stat label="Lucro bruto" value={formatMoney(data.grossProfit)} hint={data.netRevenue ? `${Math.round((data.grossProfit / data.netRevenue) * 100)}% da receita` : undefined} />
            <Stat label="Despesas" value={formatMoney(data.expensesTotal)} />
            <Stat label="Resultado" value={formatMoney(data.result)} tone={data.result < 0 ? "red" : "green"} hint={data.result < 0 ? "Prejuízo no mês" : "Lucro no mês"} />
          </div>
          <Card title={<span>Demonstrativo de {fmtMonth(month).toLowerCase()}</span>}>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {rows.map((r, i) => (
                  <tr key={i} className={cn(r.strong && "bg-panel-2/50")}>
                    <td className={cn("py-2", r.indent ? "pl-4 text-slate-300" : "pl-2 font-semibold")}>{r.label}</td>
                    <td
                      className={cn(
                        "py-2 pr-2 text-right tabular",
                        r.strong && "font-semibold",
                        r.tone && (r.value < 0 ? "text-red-400" : "text-emerald-400"),
                        !r.strong && r.value < 0 && "text-slate-400",
                      )}
                    >
                      {formatMoney(r.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-muted">
              Receitas pela data de fechamento das sessões e vendas; despesas pelo vencimento (competência). Compras de mercadoria não entram como despesa: o custo
              aparece quando o produto é vendido.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
