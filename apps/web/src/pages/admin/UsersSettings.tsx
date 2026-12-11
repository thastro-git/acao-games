import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, Input, PageHeader, Spinner } from "../../components/ui";
import { put } from "../../lib/api";
import { useSettings } from "../../lib/queries";
import type { Settings } from "../../lib/types";
import { CrudPage } from "./CrudPage";

interface UserRow {
  id: string;
  name: string;
  username: string;
  role: "manager" | "attendant";
  active: boolean;
  password?: string | null;
}

export function UsersPage() {
  return (
    <CrudPage<UserRow>
      title="Usuários"
      subtitle="Quem acessa o sistema. O gestor vê tudo; o atendente opera as TVs."
      endpoint="/api/users"
      newLabel="Novo usuário"
      defaults={{ name: "", username: "", role: "attendant", active: true, password: null }}
      fields={[
        { key: "name", label: "Nome", type: "text", required: true },
        { key: "username", label: "Usuário (login)", type: "text", required: true },
        {
          key: "role",
          label: "Perfil",
          type: "choice",
          options: [
            { value: "attendant", label: "Atendente" },
            { value: "manager", label: "Gestor (acesso geral)" },
          ],
        },
        { key: "password", label: "Senha", type: "text", hint: "Ao editar, deixe em branco para manter a atual. Mínimo 6 caracteres." },
      ]}
      columns={[
        { label: "Nome", render: (r) => <strong>{r.name}</strong> },
        { label: "Usuário", render: (r) => r.username },
        { label: "Perfil", render: (r) => (r.role === "manager" ? <Badge color="violet">Gestor</Badge> : <Badge>Atendente</Badge>) },
      ]}
    />
  );
}

export function SettingsPage() {
  const { data, isLoading } = useSettings();
  const qc = useQueryClient();
  const [form, setForm] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  if (isLoading || !form) return <Spinner />;

  const num = (k: keyof Settings) => ({
    type: "number",
    value: form[k] as number,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: Number(e.target.value) }),
  });

  async function save() {
    setSaving(true);
    try {
      await put("/api/settings", {
        businessName: form!.businessName,
        toleranceMinutes: form!.toleranceMinutes,
        warnBeforeMinutes: form!.warnBeforeMinutes,
        extraAlertEveryMinutes: form!.extraAlertEveryMinutes,
      });
      toast.success("Configurações salvas");
      qc.invalidateQueries();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl">
      <PageHeader title="Configurações" />
      <div className="grid gap-4 rounded-2xl border border-line bg-panel p-5">
        <Field label="Nome do estabelecimento">
          <Input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
        </Field>
        <Field
          label="Tolerância máxima (minutos)"
          hint="Se o tempo passar de um bloco de 30 min por até este valor, o atendente pode escolher não cobrar o bloco seguinte. 0 = desligada."
        >
          <Input {...num("toleranceMinutes")} min={0} max={29} />
        </Field>
        <Field label="Aviso antes de acabar (minutos)">
          <Input {...num("warnBeforeMinutes")} min={0} max={30} />
        </Field>
        <Field label="Alerta de tempo extra a cada (minutos)" hint="Toca um som diferente dos outros alertas.">
          <Input {...num("extraAlertEveryMinutes")} min={1} max={120} />
        </Field>
        <Button onClick={save} loading={saving} className="justify-self-start">
          Salvar
        </Button>
      </div>
    </div>
  );
}
