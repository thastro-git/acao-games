import { Money } from "../../components/ui";
import { useConsoleTypes } from "../../lib/queries";
import type { Addon, ConsoleType, FinanceCategory, Game, Station, Supplier } from "../../lib/types";
import { CrudPage } from "./CrudPage";

export function ConsoleTypesPage() {
  return (
    <CrudPage<ConsoleType>
      title="Consoles e preços"
      subtitle="Preço de 30 min e preço da hora (pode ser diferente de 2× 30 min)."
      endpoint="/api/console-types"
      newLabel="Novo console"
      defaults={{ name: "", price30: 0, priceHour: 0, active: true }}
      fields={[
        { key: "name", label: "Nome", type: "text", required: true, full: true },
        { key: "price30", label: "Valor de 30 minutos", type: "money" },
        { key: "priceHour", label: "Valor da hora", type: "money" },
      ]}
      columns={[
        { label: "Console", render: (r) => <strong>{r.name}</strong> },
        { label: "30 min", render: (r) => <Money value={r.price30} />, align: "right" },
        { label: "1 hora", render: (r) => <Money value={r.priceHour} />, align: "right" },
      ]}
    />
  );
}

export function StationsPage() {
  const { data: types = [] } = useConsoleTypes();
  const options = types.map((t) => ({ value: t.id, label: t.name }));
  return (
    <CrudPage<Station>
      title="TVs"
      subtitle="Cada TV com o seu videogame."
      endpoint="/api/stations"
      newLabel="Nova TV"
      defaults={{ number: 0, name: "", consoleTypeId: "", active: true }}
      fields={[
        { key: "number", label: "Número (ordem no painel)", type: "number", min: 1, required: true },
        { key: "name", label: "Nome", type: "text", required: true },
        { key: "consoleTypeId", label: "Console", type: "select", options, required: true },
      ]}
      columns={[
        { label: "TV", render: (r) => <strong>{r.name}</strong> },
        { label: "Nº", render: (r) => r.number },
        { label: "Console", render: (r) => types.find((t) => t.id === r.consoleTypeId)?.name ?? "—" },
      ]}
    />
  );
}

export function GamesPage() {
  const { data: types = [] } = useConsoleTypes();
  return (
    <CrudPage<Game>
      title="Jogos"
      subtitle="Usados para saber quais jogos são mais jogados."
      endpoint="/api/games"
      newLabel="Novo jogo"
      defaults={{ name: "", consoleTypeId: null, active: true }}
      searchable={(r) => r.name}
      fields={[
        { key: "name", label: "Nome do jogo", type: "text", required: true, full: true },
        {
          key: "consoleTypeId",
          label: "Disponível em",
          type: "select",
          empty: "Todos os consoles",
          options: types.map((t) => ({ value: t.id, label: t.name })),
        },
      ]}
      columns={[
        { label: "Jogo", render: (r) => <strong>{r.name}</strong> },
        { label: "Console", render: (r) => types.find((t) => t.id === r.consoleTypeId)?.name ?? "Todos" },
      ]}
    />
  );
}

export function AddonsPage() {
  return (
    <CrudPage<Addon>
      title="Adicionais"
      subtitle="Controle extra, headset… Cobrança por hora ou valor fixo."
      endpoint="/api/addons"
      newLabel="Novo adicional"
      defaults={{ name: "", chargeType: "hourly", price: 0, proportionalDefault: false, active: true }}
      fields={[
        { key: "name", label: "Nome", type: "text", required: true, full: true },
        {
          key: "chargeType",
          label: "Tipo de cobrança",
          type: "choice",
          options: [
            { value: "hourly", label: "Valor por hora" },
            { value: "fixed", label: "Valor fixo (independe do tempo)" },
          ],
        },
        { key: "price", label: "Valor", type: "money" },
        {
          key: "proportionalDefault",
          label: "Vir marcado \"proporcional em 30 min\"",
          type: "boolean",
          hint: "Por hora: em sessões de 30 min o padrão é cobrar a hora cheia. Marque para já vir cobrando metade.",
        },
      ]}
      columns={[
        { label: "Adicional", render: (r) => <strong>{r.name}</strong> },
        { label: "Cobrança", render: (r) => (r.chargeType === "hourly" ? "Por hora" : "Fixo") },
        { label: "Valor", render: (r) => <Money value={r.price} />, align: "right" },
      ]}
    />
  );
}

export function SuppliersPage() {
  return (
    <CrudPage<Supplier>
      title="Fornecedores"
      subtitle="De quem você compra mercadoria e serviços."
      endpoint="/api/suppliers"
      newLabel="Novo fornecedor"
      defaults={{ name: "", document: null, phone: null, email: null, contact: null, notes: null, active: true }}
      searchable={(r) => `${r.name} ${r.document ?? ""} ${r.contact ?? ""}`}
      fields={[
        { key: "name", label: "Nome", type: "text", required: true, full: true },
        { key: "document", label: "CNPJ / CPF", type: "text" },
        { key: "contact", label: "Pessoa de contato", type: "text" },
        { key: "phone", label: "Telefone / WhatsApp", type: "text" },
        { key: "email", label: "E-mail", type: "text" },
        { key: "notes", label: "Observações", type: "text", full: true },
      ]}
      columns={[
        { label: "Fornecedor", render: (r) => <strong>{r.name}</strong> },
        { label: "Contato", render: (r) => r.contact ?? "—", hideOnMobile: true },
        { label: "Telefone", render: (r) => r.phone ?? "—" },
      ]}
    />
  );
}

export function FinanceCategoriesPage() {
  return (
    <CrudPage<FinanceCategory>
      title="Categorias financeiras"
      subtitle="Usadas nas contas a pagar e a receber e no resultado do mês."
      endpoint="/api/finance-categories"
      newLabel="Nova categoria"
      defaults={{ name: "", type: "expense", active: true }}
      fields={[
        { key: "name", label: "Nome", type: "text", required: true, full: true },
        {
          key: "type",
          label: "Tipo",
          type: "choice",
          options: [
            { value: "expense", label: "Despesa" },
            { value: "income", label: "Receita" },
          ],
        },
      ]}
      columns={[
        { label: "Categoria", render: (r) => <strong>{r.name}</strong> },
        { label: "Tipo", render: (r) => (r.type === "expense" ? "Despesa" : "Receita") },
      ]}
    />
  );
}
