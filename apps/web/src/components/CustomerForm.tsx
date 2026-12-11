import { useQueryClient } from "@tanstack/react-query";
import { Baby, ShieldAlert } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { post, put } from "../lib/api";
import type { Customer } from "../lib/types";
import { Button, Checkbox, Field, Input, Modal, Textarea } from "./ui";

type Form = Omit<Customer, "id" | "balance">;

const empty: Form = {
  name: "",
  nickname: null,
  phone: null,
  document: null,
  birthDate: null,
  notes: null,
  isChild: false,
  guardianName: null,
  guardianPhone: null,
  guardianAddress: null,
  active: true,
};

export function CustomerForm({
  open,
  customer,
  initialName,
  onClose,
  onSaved,
}: {
  open: boolean;
  customer?: Customer | null;
  initialName?: string;
  onClose: () => void;
  onSaved?: (c: Customer) => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(empty);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm(customer ? { ...customer } : { ...empty, name: initialName ?? "" });
  }, [open, customer, initialName]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const text = (k: keyof Form) => ({
    value: (form[k] as string | null) ?? "",
    onChange: (e: { target: { value: string } }) => set(k, (e.target.value || null) as never),
  });

  const guardianMissing = form.isChild && (!form.guardianName || !form.guardianPhone || !form.guardianAddress);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (guardianMissing) return toast.error("Preencha os dados do responsável legal.");
    setSaving(true);
    try {
      const saved = customer
        ? await put<Customer>(`/api/customers/${customer.id}`, form)
        : await post<Customer>("/api/customers", form);
      toast.success(customer ? "Cliente atualizado" : "Cliente cadastrado");
      qc.invalidateQueries({ queryKey: ["catalog", "customers"] });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={customer ? "Editar cliente" : "Novo cliente"}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button form="customer-form" type="submit" loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome completo *" className="sm:col-span-2">
          <Input required autoFocus {...text("name")} />
        </Field>
        <Field label="Apelido">
          <Input {...text("nickname")} placeholder="Como é chamado" />
        </Field>
        <Field label="Telefone / WhatsApp">
          <Input inputMode="tel" {...text("phone")} />
        </Field>
        <Field label="CPF / Documento">
          <Input {...text("document")} />
        </Field>
        <Field label="Data de nascimento">
          <Input type="date" {...text("birthDate")} />
        </Field>

        <div className="sm:col-span-2">
          <Checkbox
            checked={form.isChild}
            onChange={(v) => set("isChild", v)}
            label={
              <span className="flex items-center gap-2">
                <Baby className="size-4" /> É criança / menor de idade
              </span>
            }
            hint="Exige os dados do responsável legal para casos de emergência."
          />
        </div>

        {form.isChild && (
          <div className="grid gap-4 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 sm:col-span-2 sm:grid-cols-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-300 sm:col-span-2">
              <ShieldAlert className="size-4" /> Responsável legal (emergência)
            </div>
            <Field label="Nome do responsável *">
              <Input required {...text("guardianName")} />
            </Field>
            <Field label="Telefone do responsável *">
              <Input required inputMode="tel" {...text("guardianPhone")} />
            </Field>
            <Field label="Endereço do responsável *" className="sm:col-span-2">
              <Input required {...text("guardianAddress")} />
            </Field>
          </div>
        )}

        <Field label="Observações" className="sm:col-span-2">
          <Textarea {...text("notes")} />
        </Field>
        {customer && (
          <div className="sm:col-span-2">
            <Checkbox checked={form.active} onChange={(v) => set("active", v)} label="Cadastro ativo" />
          </div>
        )}
      </form>
    </Modal>
  );
}
