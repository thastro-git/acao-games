import { Baby, Search, UserPlus, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useCustomers } from "../lib/queries";
import type { Customer } from "../lib/types";
import { CustomerForm } from "./CustomerForm";
import { Badge, Button, Input, Money } from "./ui";

/** Busca de cliente com opção de cadastrar na hora. */
export function CustomerPicker({ value, onChange }: { value: Customer | null; onChange: (c: Customer | null) => void }) {
  const { data: customers = [] } = useCustomers();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    return customers
      .filter((c) => c.active)
      .filter((c) => [c.name, c.nickname, c.phone].some((v) => v?.toLowerCase().includes(term)))
      .slice(0, 6);
  }, [customers, q]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-2/50 bg-brand/10 p-3">
        <div>
          <div className="flex items-center gap-2 font-medium">
            {value.name}
            {value.isChild && (
              <Badge color="amber">
                <Baby className="size-3" /> criança
              </Badge>
            )}
          </div>
          <div className="text-sm text-muted">
            {value.phone ?? "sem telefone"} · saldo <Money value={value.balance} signed />
          </div>
        </div>
        <button onClick={() => onChange(null)} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-panel-2" aria-label="Remover cliente">
          <X className="size-5" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, apelido ou telefone" className="pl-9" />
        </div>
        <Button type="button" variant="secondary" onClick={() => setCreating(true)} title="Cadastrar cliente">
          <UserPlus className="size-4" />
          <span className="hidden sm:inline">Novo</span>
        </Button>
      </div>
      {results.length > 0 && (
        <div className="absolute inset-x-0 top-12 z-10 overflow-hidden rounded-xl border border-line bg-panel-2 shadow-xl">
          {results.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                onChange(c);
                setQ("");
              }}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-line"
            >
              <span>
                {c.name}
                {c.nickname && <span className="text-muted"> ({c.nickname})</span>}
              </span>
              {c.isChild && <Badge color="amber">criança</Badge>}
            </button>
          ))}
        </div>
      )}
      <CustomerForm open={creating} initialName={q} onClose={() => setCreating(false)} onSaved={(c) => onChange(c)} />
    </div>
  );
}
