import { formatMinutes, PAYMENT_METHODS, type PaymentMethod } from "@acao/core";
import { useQuery } from "@tanstack/react-query";
import { Baby, HandCoins, Pencil, Phone, Scale, Search, ShieldAlert, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { CustomerForm } from "../components/CustomerForm";
import { Badge, Button, Choice, Empty, Field, Input, Modal, Money, MoneyInput, PageHeader, Spinner } from "../components/ui";
import { get, post, uuid } from "../lib/api";
import { useAction, useCustomers } from "../lib/queries";
import { useAuth } from "../lib/session";
import type { Customer, LedgerEntry, Session } from "../lib/types";

export function CustomersPage() {
  const { data: customers, isLoading } = useCustomers();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Customer | null | "new">(null);
  const [viewing, setViewing] = useState<Customer | null>(null);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (customers ?? []).filter((c) => !t || [c.name, c.nickname, c.phone, c.document].some((v) => v?.toLowerCase().includes(t)));
  }, [customers, q]);

  const debt = (customers ?? []).reduce((s, c) => s + (c.balance < 0 ? -c.balance : 0), 0);

  return (
    <div>
      <PageHeader
        title="Clientes"
        subtitle={
          <>
            {customers?.length ?? 0} cadastrados · a receber em contas: <Money value={debt} className="text-red-300" />
          </>
        }
        actions={
          <Button onClick={() => setEditing("new")}>
            <UserPlus className="size-4" /> Novo cliente
          </Button>
        }
      />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nome, apelido, telefone ou documento" className="pl-9" />
      </div>

      {isLoading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty>Nenhum cliente encontrado.</Empty>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Nome</th>
                <th className="hidden px-4 py-3 font-medium sm:table-cell">Telefone</th>
                <th className="px-4 py-3 text-right font-medium">Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((c) => (
                <tr key={c.id} onClick={() => setViewing(c)} className="cursor-pointer hover:bg-panel-2">
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {c.name}
                      {c.nickname && <span className="font-normal text-muted">({c.nickname})</span>}
                      {c.isChild && (
                        <Badge color="amber">
                          <Baby className="size-3" /> criança
                        </Badge>
                      )}
                      {!c.active && <Badge>inativo</Badge>}
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-muted sm:table-cell">{c.phone ?? "—"}</td>
                  <td className="px-4 py-3 text-right">
                    <Money value={c.balance} signed />
                    <div className="text-xs text-muted">{c.balance < 0 ? "deve" : c.balance > 0 ? "crédito" : ""}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CustomerForm open={editing !== null} customer={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      {viewing && (
        <CustomerDetail
          customer={customers?.find((c) => c.id === viewing.id) ?? viewing}
          onClose={() => setViewing(null)}
          onEdit={(c) => {
            setViewing(null);
            setEditing(c);
          }}
        />
      )}
    </div>
  );
}

function CustomerDetail({ customer: c, onClose, onEdit }: { customer: Customer; onClose: () => void; onEdit: (c: Customer) => void }) {
  const { data: sessions, isLoading } = useQuery({
    queryKey: ["customer-sessions", c.id],
    queryFn: () => get<Session[]>(`/api/sessions?customerId=${c.id}&limit=200`),
  });
  const { isManager } = useAuth();
  const [action, setAction] = useState<null | "pay" | "adjust">(null);
  const [tab, setTab] = useState<"history" | "ledger">(c.balance !== 0 ? "ledger" : "history");
  const { data: ledger } = useQuery({
    queryKey: ["customer-ledger", c.id, c.balance],
    queryFn: () => get<LedgerEntry[]>(`/api/customers/${c.id}/ledger`),
  });
  const closed = (sessions ?? []).filter((s) => s.status === "closed");
  const totalSpent = closed.reduce((s, x) => s + x.total, 0);
  const totalMinutes = closed.reduce((s, x) => s + (x.billedMinutes ?? 0), 0);
  const favorite = useMemo(() => {
    const count: Record<string, number> = {};
    for (const s of closed) if (s.gameName) count[s.gameName] = (count[s.gameName] ?? 0) + 1;
    return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [closed]);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={c.name}
      footer={
        <>
          <Button variant="secondary" onClick={() => onEdit(c)} className="mr-auto">
            <Pencil className="size-4" /> Editar cadastro
          </Button>
          {isManager && (
            <Button variant="secondary" onClick={() => setAction("adjust")}>
              <Scale className="size-4" /> Ajustar saldo
            </Button>
          )}
          <Button variant="success" onClick={() => setAction("pay")}>
            <HandCoins className="size-4" /> {c.balance < 0 ? "Receber dívida" : "Receber / deixar crédito"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Saldo" value={<Money value={c.balance} signed />} />
          <Stat label="Visitas" value={closed.length} />
          <Stat label="Tempo jogado" value={formatMinutes(totalMinutes)} />
          <Stat label="Total gasto" value={<Money value={totalSpent} />} />
        </div>
        {favorite && <p className="text-sm text-muted">Jogo mais jogado: <strong className="text-white">{favorite}</strong></p>}
        {c.phone && (
          <p className="flex items-center gap-2 text-sm">
            <Phone className="size-4 text-muted" /> {c.phone}
          </p>
        )}
        {c.isChild && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 font-semibold text-amber-300">
              <ShieldAlert className="size-4" /> Responsável legal
            </div>
            <div>{c.guardianName}</div>
            <div className="text-muted">{c.guardianPhone}</div>
            <div className="text-muted">{c.guardianAddress}</div>
          </div>
        )}
        {c.notes && <p className="text-sm text-muted">{c.notes}</p>}

        <Choice
          value={tab}
          onChange={setTab}
          className="mt-2"
          options={[
            { value: "history", label: "Visitas" },
            { value: "ledger", label: "Extrato da conta" },
          ]}
        />
        {tab === "history" &&
          (isLoading ? (
            <Spinner />
          ) : !sessions?.length ? (
            <p className="text-sm text-muted">Sem visitas ainda.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line text-sm">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {new Date(s.startedAt).toLocaleDateString("pt-BR")} · {s.stationName} · {s.gameName ?? "—"}
                    <span className="block text-xs text-muted">
                      {s.status === "active" ? "em andamento" : s.status === "canceled" ? "cancelada" : formatMinutes(s.billedMinutes ?? 0)}
                    </span>
                  </span>
                  <Money value={s.total} />
                </li>
              ))}
            </ul>
          ))}
        {tab === "ledger" &&
          (!ledger?.length ? (
            <p className="text-sm text-muted">Nenhuma movimentação na conta.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line text-sm">
              {ledger.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {l.description}
                    <span className="block text-xs text-muted">
                      {new Date(l.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · {l.userName ?? "—"}
                    </span>
                  </span>
                  <span className="text-right">
                    <Money value={l.amount} signed />
                    <span className="block text-xs text-muted">
                      saldo <Money value={l.balanceAfter} />
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ))}
        {action === "pay" && <ReceivePayment customer={c} onClose={() => setAction(null)} />}
        {action === "adjust" && <AdjustBalance customer={c} onClose={() => setAction(null)} />}
      </div>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2/50 p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

function ReceivePayment({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const [amount, setAmount] = useState(customer.balance < 0 ? -customer.balance : 0);
  const [method, setMethod] = useState<PaymentMethod>("pix");
  const pay = useAction(() => post(`/api/customers/${customer.id}/payments`, { id: uuid(), method, amount }), "Pagamento registrado");
  const after = customer.balance + amount;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Receber de ${customer.name}`}
      footer={
        <Button variant="success" disabled={amount <= 0} loading={pay.isPending} onClick={() => pay.mutate(undefined, { onSuccess: onClose })}>
          Registrar
        </Button>
      }
    >
      <div className="grid gap-4">
        <div className="flex justify-between rounded-xl border border-line p-3">
          <span className="text-muted">Saldo atual</span>
          <Money value={customer.balance} signed />
        </div>
        <Field label="Valor recebido">
          <MoneyInput autoFocus value={amount} onChange={setAmount} />
        </Field>
        <Choice
          value={method}
          onChange={setMethod}
          options={(Object.keys(PAYMENT_METHODS) as PaymentMethod[])
            .filter((m) => m !== "account")
            .map((m) => ({ value: m, label: PAYMENT_METHODS[m] }))}
        />
        <div className="flex justify-between text-sm">
          <span className="text-muted">Saldo depois</span>
          <span>
            <Money value={after} signed /> {after > 0 ? "(fica de crédito)" : after < 0 ? "(ainda deve)" : "(quitado)"}
          </span>
        </div>
        <p className="text-xs text-muted">O valor entra no caixa aberto.</p>
      </div>
    </Modal>
  );
}

function AdjustBalance({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState("");
  const signed = direction === "credit" ? amount : -amount;
  const adjust = useAction(() => post(`/api/customers/${customer.id}/adjust`, { amount: signed, reason }), "Saldo ajustado");
  return (
    <Modal
      open
      onClose={onClose}
      title="Ajustar saldo"
      footer={
        <Button disabled={amount <= 0 || reason.trim().length < 3} loading={adjust.isPending} onClick={() => adjust.mutate(undefined, { onSuccess: onClose })}>
          Ajustar
        </Button>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">Não mexe no caixa. Use para perdoar dívida, corrigir erro ou dar crédito de cortesia. Fica no log.</p>
        <Choice
          value={direction}
          onChange={setDirection}
          options={[
            { value: "credit", label: "A favor do cliente (+)" },
            { value: "debit", label: "Contra o cliente (−)" },
          ]}
        />
        <Field label="Valor">
          <MoneyInput autoFocus value={amount} onChange={setAmount} />
        </Field>
        <Field label="Motivo">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="flex justify-between text-sm">
          <span className="text-muted">Saldo depois</span>
          <Money value={customer.balance + signed} signed />
        </div>
      </div>
    </Modal>
  );
}
