import { formatMinutes } from "@acao/core";
import { useQuery } from "@tanstack/react-query";
import { Baby, Pencil, Phone, Search, ShieldAlert, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { CustomerForm } from "../components/CustomerForm";
import { Badge, Button, Empty, Input, Modal, Money, PageHeader, Spinner } from "../components/ui";
import { get } from "../lib/api";
import { useCustomers } from "../lib/queries";
import type { Customer, Session } from "../lib/types";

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
        <Button variant="secondary" onClick={() => onEdit(c)}>
          <Pencil className="size-4" /> Editar cadastro
        </Button>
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

        <h3 className="mt-2 font-semibold">Histórico</h3>
        {isLoading ? (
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
        )}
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
