import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Badge, Button, Checkbox, Choice, Empty, Field, Input, Modal, MoneyInput, PageHeader, Select, Spinner } from "../../components/ui";
import { get, post, put } from "../../lib/api";

export type FieldDef<T> = {
  key: keyof T & string;
  label: string;
  hint?: string;
  required?: boolean;
  full?: boolean;
} & (
  | { type: "text" }
  | { type: "number"; min?: number }
  | { type: "money" }
  | { type: "boolean" }
  | { type: "select"; options: { value: string; label: string }[]; empty?: string }
  | { type: "choice"; options: { value: string; label: string }[] }
);

export interface Column<T> {
  label: string;
  render: (row: T) => ReactNode;
  align?: "right";
  hideOnMobile?: boolean;
}

export function CrudPage<T extends { id: string; active: boolean }>({
  title,
  subtitle,
  endpoint,
  fields,
  columns,
  defaults,
  searchable,
  newLabel = "Novo",
}: {
  title: string;
  subtitle?: ReactNode;
  endpoint: string;
  fields: FieldDef<T>[];
  columns: Column<T>[];
  defaults: Omit<T, "id">;
  searchable?: (row: T) => string;
  newLabel?: string;
}) {
  const qc = useQueryClient();
  const queryKey = ["catalog", endpoint.replace("/api/", "")];
  const { data, isLoading } = useQuery({ queryKey, queryFn: () => get<T[]>(endpoint) });
  const [editing, setEditing] = useState<T | "new" | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter((r) => !t || !searchable || searchable(r).toLowerCase().includes(t));
  }, [data, q, searchable]);

  function open(row: T | "new") {
    setEditing(row);
    if (row === "new") setForm({ ...defaults });
    else {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = row as Record<string, unknown>;
      setForm(rest);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      for (const f of fields) body[f.key] = form[f.key] ?? null;
      body.active = form.active ?? true;
      if (editing === "new") await post(endpoint, body);
      else if (editing) await put(`${endpoint}/${editing.id}`, body);
      toast.success("Salvo");
      qc.invalidateQueries({ queryKey: ["catalog"] });
      qc.invalidateQueries({ queryKey: ["board"] });
      setEditing(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <Button onClick={() => open("new")}>
            <Plus className="size-4" /> {newLabel}
          </Button>
        }
      />
      {searchable && (
        <div className="relative mb-4 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="pl-9" />
        </div>
      )}
      {isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Empty>Nada cadastrado ainda.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel text-muted">
              <tr>
                {columns.map((c) => (
                  <th key={c.label} className={`px-4 py-3 font-medium ${c.align === "right" ? "text-right" : ""} ${c.hideOnMobile ? "hidden sm:table-cell" : ""}`}>
                    {c.label}
                  </th>
                ))}
                <th className="w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} onClick={() => open(r)} className={`cursor-pointer hover:bg-panel-2 ${r.active ? "" : "opacity-50"}`}>
                  {columns.map((c, i) => (
                    <td key={c.label} className={`px-4 py-3 ${c.align === "right" ? "text-right" : ""} ${c.hideOnMobile ? "hidden sm:table-cell" : ""}`}>
                      {c.render(r)}
                      {i === 0 && !r.active && (
                        <span className="ml-2">
                          <Badge>inativo</Badge>
                        </span>
                      )}
                    </td>
                  ))}
                  <td className="px-2 text-muted">
                    <Pencil className="size-4" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? newLabel : "Editar"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button type="submit" form="crud-form" loading={saving}>
              Salvar
            </Button>
          </>
        }
      >
        <form id="crud-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          {fields.map((f) => {
            const v = form[f.key];
            const cls = f.full || f.type === "boolean" || f.type === "choice" ? "sm:col-span-2" : "";
            if (f.type === "boolean")
              return (
                <div key={f.key} className={cls}>
                  <Checkbox checked={!!v} onChange={(x) => set(f.key, x)} label={f.label} hint={f.hint} />
                </div>
              );
            return (
              <Field key={f.key} label={f.label + (f.required ? " *" : "")} hint={f.hint} className={cls}>
                {f.type === "text" && <Input required={f.required} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value || null)} />}
                {f.type === "number" && (
                  <Input type="number" required={f.required} min={f.min} value={(v as number) ?? 0} onChange={(e) => set(f.key, Number(e.target.value))} />
                )}
                {f.type === "money" && <MoneyInput value={(v as number) ?? 0} onChange={(x) => set(f.key, x)} />}
                {f.type === "select" && (
                  <Select required={f.required} value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value || null)}>
                    {(f.empty !== undefined || !f.required) && <option value="">{f.empty ?? "—"}</option>}
                    {f.required && !v && <option value="">Selecione…</option>}
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                )}
                {f.type === "choice" && <Choice value={(v as string) ?? ""} onChange={(x) => set(f.key, x)} options={f.options} />}
              </Field>
            );
          })}
          {editing !== "new" && (
            <div className="sm:col-span-2">
              <Checkbox checked={form.active !== false} onChange={(x) => set("active", x)} label="Ativo" hint="Inativos não aparecem para o atendente." />
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
