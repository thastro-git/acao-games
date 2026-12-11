import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatMoney } from "@acao/core";
import { AlertTriangle, ClipboardList, History, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Badge,
  Button,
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
  cn,
} from "../../components/ui";
import { get, post, put, uuid } from "../../lib/api";
import { addMonthsISO, fmtDate, todayBR } from "../../lib/dates";
import { BILL_METHODS, MOVEMENT_LABEL, type BillMethod } from "../../lib/labels";
import { useProducts } from "../../lib/queries";
import type { Product, Purchase, StockMovement, StockSummary, Supplier } from "../../lib/types";

export function StockPage() {
  const [tab, setTab] = useState<"products" | "purchases">("products");
  return (
    <div>
      <PageHeader title="Estoque" subtitle="Produtos, entradas de mercadoria, ajustes e inventário." />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "products", label: "Produtos" },
          { value: "purchases", label: "Entradas (compras)" },
        ]}
      />
      {tab === "products" ? <ProductsTab /> : <PurchasesTab />}
    </div>
  );
}

const margin = (p: Product) => (p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : 0);

export function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-slate-100"
    >
      {children}
    </button>
  );
}

// ───────────────────────── Produtos ─────────────────────────

function ProductsTab() {
  const qc = useQueryClient();
  const { data: products = [], isLoading } = useProducts();
  const { data: summary } = useQuery({ queryKey: ["catalog", "stock-summary"], queryFn: () => get<StockSummary>("/api/stock/summary") });
  const [q, setQ] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [adjusting, setAdjusting] = useState<Product | null>(null);
  const [history, setHistory] = useState<Product | null>(null);
  const [inventory, setInventory] = useState<Record<string, string> | null>(null);
  const [savingInv, setSavingInv] = useState(false);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter(
      (p) =>
        (!t || `${p.name} ${p.category ?? ""} ${p.barcode ?? ""}`.toLowerCase().includes(t)) &&
        (!onlyLow || (p.active && p.stock <= p.minStock)),
    );
  }, [products, q, onlyLow]);

  async function saveInventory() {
    if (!inventory) return;
    const items = Object.entries(inventory)
      .filter(([, v]) => v.trim() !== "")
      .map(([productId, v]) => ({ productId, counted: Math.max(0, Math.floor(Number(v))) }))
      .filter((i) => Number.isFinite(i.counted));
    if (!items.length) return toast.error("Digite a contagem de pelo menos um produto.");
    setSavingInv(true);
    try {
      const res = await post<{ changes: { name: string; from: number; to: number }[] }>("/api/stock/inventory", { items, notes: "Inventário" });
      toast.success(res.changes.length ? `Inventário salvo: ${res.changes.length} produto(s) corrigido(s).` : "Inventário salvo: tudo batia.");
      setInventory(null);
      qc.invalidateQueries({ queryKey: ["catalog"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingInv(false);
    }
  }

  return (
    <div>
      {summary && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Produtos ativos" value={summary.products} hint={`${summary.units} unidades em estoque`} />
          <Stat label="Estoque a preço de custo" value={formatMoney(summary.costValue)} />
          <Stat label="Estoque a preço de venda" value={formatMoney(summary.saleValue)} />
          <Stat
            label="Abaixo do mínimo"
            value={summary.low}
            tone={summary.low ? "amber" : undefined}
            icon={summary.low ? <AlertTriangle className="size-4 text-amber-300" /> : undefined}
            hint={summary.low ? "Use o filtro \"Só abaixo do mínimo\"" : "Tudo em ordem"}
          />
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto ou código" className="pl-9" />
        </div>
        <Button variant={onlyLow ? "warning" : "secondary"} onClick={() => setOnlyLow((v) => !v)}>
          <AlertTriangle className="size-4" /> Só abaixo do mínimo
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          {inventory ? (
            <>
              <Button variant="secondary" onClick={() => setInventory(null)}>
                <X className="size-4" /> Cancelar inventário
              </Button>
              <Button variant="success" loading={savingInv} onClick={saveInventory}>
                Salvar contagem
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setInventory({})}>
                <ClipboardList className="size-4" /> Fazer inventário
              </Button>
              <Button onClick={() => setEditing("new")}>
                <Plus className="size-4" /> Novo produto
              </Button>
            </>
          )}
        </div>
      </div>
      {inventory && (
        <p className="mb-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-200">
          Digite a quantidade contada na prateleira. Só os produtos preenchidos são conferidos; as diferenças ficam registradas no histórico.
        </p>
      )}

      {isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Empty>{products.length ? "Nenhum produto encontrado." : "Nenhum produto cadastrado ainda."}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Produto</th>
                <th className="hidden px-4 py-3 text-right font-medium md:table-cell">Custo</th>
                <th className="px-4 py-3 text-right font-medium">Venda</th>
                <th className="hidden px-4 py-3 text-right font-medium md:table-cell">Margem</th>
                <th className="px-4 py-3 text-right font-medium">Estoque</th>
                {inventory ? <th className="px-4 py-3 text-right font-medium">Contado</th> : <th className="w-32" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => {
                const low = p.active && p.stock <= p.minStock;
                const counted = inventory?.[p.id] ?? "";
                const diff = counted.trim() !== "" ? Math.floor(Number(counted)) - p.stock : 0;
                return (
                  <tr key={p.id} className={cn("hover:bg-panel-2/50", !p.active && "opacity-50")}>
                    <td className="px-4 py-3">
                      <div className="font-medium">
                        {p.name} {!p.active && <Badge>inativo</Badge>}
                      </div>
                      <div className="text-xs text-muted">
                        {[p.category, p.barcode].filter(Boolean).join(" · ") || "sem categoria"} · mínimo {p.minStock}
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-right md:table-cell">
                      <Money value={p.cost} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Money value={p.price} />
                    </td>
                    <td className={cn("hidden px-4 py-3 text-right tabular md:table-cell", margin(p) < 20 && "text-amber-300")}>{margin(p)}%</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <span className={cn("tabular font-semibold", low && "text-amber-300", p.stock < 0 && "text-red-400")}>{p.stock}</span>
                      {low && <AlertTriangle className="ml-1 inline size-3.5 text-amber-300" aria-label="abaixo do mínimo" />}
                    </td>
                    {inventory ? (
                      <td className="px-4 py-2 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {diff !== 0 && (
                            <span className={cn("text-xs tabular", diff > 0 ? "text-emerald-400" : "text-red-400")}>
                              {diff > 0 ? "+" : ""}
                              {diff}
                            </span>
                          )}
                          <Input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={counted}
                            onChange={(e) => setInventory((inv) => ({ ...inv, [p.id]: e.target.value }))}
                            className="h-9 w-20 text-right"
                            aria-label={`Contado de ${p.name}`}
                          />
                        </div>
                      </td>
                    ) : (
                      <td className="px-2 py-2">
                        <div className="flex justify-end gap-1">
                          <IconBtn title="Ajustar estoque" onClick={() => setAdjusting(p)}>
                            <SlidersHorizontal className="size-4" />
                          </IconBtn>
                          <IconBtn title="Histórico" onClick={() => setHistory(p)}>
                            <History className="size-4" />
                          </IconBtn>
                          <IconBtn title="Editar" onClick={() => setEditing(p)}>
                            <Pencil className="size-4" />
                          </IconBtn>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && <ProductModal product={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {adjusting && <AdjustModal product={adjusting} onClose={() => setAdjusting(null)} />}
      {history && <HistoryModal product={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function ProductModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: product?.name ?? "",
    category: product?.category ?? "",
    barcode: product?.barcode ?? "",
    price: product?.price ?? 0,
    cost: product?.cost ?? 0,
    stock: 0,
    minStock: product?.minStock ?? 0,
    active: product?.active ?? true,
  });
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, category: form.category.trim() || null, barcode: form.barcode.trim() || null };
      if (product) {
        const { stock: _s, ...rest } = body;
        await put(`/api/products/${product.id}`, rest);
      } else await post("/api/products", body);
      toast.success("Produto salvo");
      qc.invalidateQueries({ queryKey: ["catalog"] });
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
      title={product ? "Editar produto" : "Novo produto"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="product-form" loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome *" className="sm:col-span-2">
          <Input required value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus />
        </Field>
        <Field label="Categoria">
          <Input value={form.category} onChange={(e) => set("category", e.target.value)} placeholder="Bebidas, salgados…" />
        </Field>
        <Field label="Código de barras">
          <Input value={form.barcode} onChange={(e) => set("barcode", e.target.value)} />
        </Field>
        <Field label="Preço de venda">
          <MoneyInput value={form.price} onChange={(v) => set("price", v)} />
        </Field>
        <Field label="Custo" hint={product ? "Atualizado sozinho pelo custo médio a cada entrada." : undefined}>
          <MoneyInput value={form.cost} onChange={(v) => set("cost", v)} />
        </Field>
        {product ? (
          <Field label="Estoque atual" hint="Para mudar, use Ajustar, Inventário ou lance uma entrada.">
            <Input value={product.stock} disabled />
          </Field>
        ) : (
          <Field label="Estoque inicial">
            <Input type="number" min={0} value={form.stock} onChange={(e) => set("stock", Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
          </Field>
        )}
        <Field label="Estoque mínimo (alerta)">
          <Input type="number" min={0} value={form.minStock} onChange={(e) => set("minStock", Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
        </Field>
        {form.price > 0 && (
          <p className="text-sm text-muted sm:col-span-2">
            Margem: <strong className="text-slate-200">{Math.round(((form.price - form.cost) / form.price) * 100)}%</strong> (lucro de{" "}
            {formatMoney(form.price - form.cost)} por unidade)
          </p>
        )}
        {product && (
          <div className="sm:col-span-2">
            <Checkbox checked={form.active} onChange={(v) => set("active", v)} label="Ativo" hint="Inativos não aparecem para venda." />
          </div>
        )}
      </form>
    </Modal>
  );
}

function AdjustModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<"in" | "out" | "loss">("loss");
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const signed = kind === "in" ? qty : -qty;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await post("/api/stock/adjust", { productId: product.id, type: kind === "loss" ? "loss" : "adjust", quantity: signed, reason });
      toast.success("Estoque ajustado");
      qc.invalidateQueries({ queryKey: ["catalog"] });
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
      title={`Ajustar estoque: ${product.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="adjust-form" loading={saving}>
            Confirmar
          </Button>
        </>
      }
    >
      <form id="adjust-form" onSubmit={submit} className="grid gap-4">
        <Choice
          value={kind}
          onChange={setKind}
          options={[
            { value: "loss", label: "Perda / vencido / quebrado" },
            { value: "out", label: "Saída (correção)" },
            { value: "in", label: "Entrada (correção)" },
          ]}
        />
        <Field label="Quantidade">
          <Input type="number" min={1} required value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
        </Field>
        <Field label="Motivo *">
          <Input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: lata amassada, contagem errada…" />
        </Field>
        <p className="text-sm text-muted">
          Estoque: <strong className="text-slate-200">{product.stock}</strong> → <strong className="text-slate-200">{product.stock + signed}</strong>
          {kind === "in" && " · Compras de fornecedor devem ser lançadas em Entradas (atualizam o custo)."}
        </p>
      </form>
    </Modal>
  );
}

function HistoryModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["catalog", "movements", product.id],
    queryFn: () => get<StockMovement[]>(`/api/products/${product.id}/movements`),
  });
  return (
    <Modal open onClose={onClose} title={`Histórico: ${product.name}`} size="lg">
      {isLoading ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty>Sem movimentações.</Empty>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-muted">
            <tr>
              <th className="py-2 font-medium">Quando</th>
              <th className="py-2 font-medium">Tipo</th>
              <th className="py-2 text-right font-medium">Qtd.</th>
              <th className="py-2 text-right font-medium">Saldo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.map((m) => (
              <tr key={m.id}>
                <td className="py-2 pr-2 align-top text-muted tabular">
                  {new Date(m.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                </td>
                <td className="py-2 pr-2">
                  <div>{MOVEMENT_LABEL[m.type] ?? m.type}</div>
                  <div className="text-xs text-muted">{[m.reason, m.userName].filter(Boolean).join(" · ")}</div>
                </td>
                <td className={cn("py-2 text-right align-top tabular font-medium", m.quantity > 0 ? "text-emerald-400" : "text-red-400")}>
                  {m.quantity > 0 ? "+" : ""}
                  {m.quantity}
                </td>
                <td className="py-2 text-right align-top tabular">{m.balanceAfter}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

// ───────────────────────── Entradas ─────────────────────────

function PurchasesTab() {
  const { data, isLoading } = useQuery({ queryKey: ["purchases"], queryFn: () => get<Purchase[]>("/api/purchases") });
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Purchase | null>(null);
  return (
    <div>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setCreating(true)}>
          <Plus className="size-4" /> Lançar entrada
        </Button>
      </div>
      {isLoading ? (
        <Spinner />
      ) : !data?.length ? (
        <Empty>Nenhuma entrada lançada. Lance aqui as compras de mercadoria: o estoque e o custo médio são atualizados.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Data</th>
                <th className="px-4 py-3 font-medium">Fornecedor</th>
                <th className="hidden px-4 py-3 font-medium sm:table-cell">Itens</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Pagamento</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((p) => (
                <tr key={p.id} onClick={() => setOpen(p)} className={cn("cursor-pointer hover:bg-panel-2", p.status === "canceled" && "opacity-50")}>
                  <td className="px-4 py-3 tabular">{fmtDate(p.date)}</td>
                  <td className="px-4 py-3">
                    {p.supplierName ?? "—"}
                    {p.invoiceNumber && <span className="text-muted"> · NF {p.invoiceNumber}</span>}
                    {p.status === "canceled" && (
                      <span className="ml-2">
                        <Badge color="red">cancelada</Badge>
                      </span>
                    )}
                  </td>
                  <td className="hidden px-4 py-3 text-muted sm:table-cell">
                    {p.items.length} produto(s) · {p.items.reduce((s, i) => s + i.quantity, 0)} un.
                  </td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    <PurchasePayBadge p={p} />
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    <Money value={p.total} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <PurchaseModal onClose={() => setCreating(false)} />}
      {open && <PurchaseDetail purchase={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function PurchasePayBadge({ p }: { p: Purchase }) {
  const live = p.bills.filter((b) => b.status !== "canceled");
  if (!live.length) return <span className="text-muted">Sem lançamento</span>;
  const paid = live.filter((b) => b.status === "paid").length;
  if (paid === live.length) return <Badge color="green">Pago</Badge>;
  return (
    <Badge color="amber">
      A pagar · {paid}/{live.length} pagas
    </Badge>
  );
}

type Line = { id: string; productId: string; quantity: number; unitCost: number };

function PurchaseModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data: products = [] } = useProducts();
  const { data: suppliers = [] } = useQuery({ queryKey: ["catalog", "suppliers"], queryFn: () => get<Supplier[]>("/api/suppliers") });
  const [id] = useState(uuid);
  const [supplierId, setSupplierId] = useState("");
  const [invoice, setInvoice] = useState("");
  const [date, setDate] = useState(todayBR());
  const [lines, setLines] = useState<Line[]>([]);
  const [mode, setMode] = useState<"paid" | "payable" | "none">("paid");
  const [method, setMethod] = useState<BillMethod>("pix");
  const [fromCash, setFromCash] = useState(false);
  const [installments, setInstallments] = useState(1);
  const [firstDue, setFirstDue] = useState(addMonthsISO(todayBR(), 1));
  const [saving, setSaving] = useState(false);
  const total = lines.reduce((s, l) => s + l.quantity * l.unitCost, 0);
  const active = products.filter((p) => p.active);

  function addProduct(productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    setLines((ls) => (ls.some((l) => l.productId === productId) ? ls : [...ls, { id: uuid(), productId, quantity: 1, unitCost: p.cost }]));
  }
  const update = (lid: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === lid ? { ...l, ...patch } : l)));

  async function submit() {
    if (!lines.length) return toast.error("Adicione pelo menos um produto.");
    setSaving(true);
    try {
      const payment =
        mode === "none"
          ? { mode }
          : mode === "paid"
            ? { mode, method, fromCash: method === "cash" && fromCash }
            : { mode, installments, firstDueDate: firstDue };
      await post("/api/purchases", {
        id,
        supplierId: supplierId || null,
        invoiceNumber: invoice.trim() || null,
        date,
        items: lines,
        payment,
      });
      toast.success("Entrada lançada: estoque atualizado");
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
      size="xl"
      title="Lançar entrada de mercadoria"
      footer={
        <>
          <div className="mr-auto self-center text-lg">
            Total: <strong className="tabular">{formatMoney(total)}</strong>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={saving} disabled={!lines.length}>
            Lançar entrada
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Fornecedor" hint={suppliers.length ? undefined : "Cadastre em Cadastros › Fornecedores"}>
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">— sem fornecedor —</option>
              {suppliers
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Nº da nota (opcional)">
            <Input value={invoice} onChange={(e) => setInvoice(e.target.value)} />
          </Field>
          <Field label="Data da compra">
            <Input type="date" value={date} max={todayBR()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        <Field label="Adicionar produto">
          <Select value="" onChange={(e) => addProduct(e.target.value)} aria-label="Adicionar produto">
            <option value="">Escolha um produto…</option>
            {active.map((p) => (
              <option key={p.id} value={p.id} disabled={lines.some((l) => l.productId === p.id)}>
                {p.name} (estoque {p.stock})
              </option>
            ))}
          </Select>
        </Field>

        {lines.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-panel-2 text-left text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Produto</th>
                  <th className="px-3 py-2 font-medium">Qtd.</th>
                  <th className="px-3 py-2 font-medium">Custo unit.</th>
                  <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {lines.map((l) => {
                  const p = products.find((x) => x.id === l.productId);
                  return (
                    <tr key={l.id}>
                      <td className="px-3 py-2">
                        {p?.name}
                        {p && l.unitCost !== p.cost && p.cost > 0 && (
                          <div className={cn("text-xs", l.unitCost > p.cost ? "text-amber-300" : "text-emerald-400")}>
                            custo atual {formatMoney(p.cost)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          type="number"
                          min={1}
                          value={l.quantity}
                          onChange={(e) => update(l.id, { quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                          className="h-9 w-20"
                          aria-label={`Quantidade de ${p?.name}`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="w-32">
                          <MoneyInput value={l.unitCost} onChange={(v) => update(l.id, { unitCost: v })} className="h-9" aria-label={`Custo de ${p?.name}`} />
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular">{formatMoney(l.quantity * l.unitCost)}</td>
                      <td className="px-1">
                        <IconBtn title="Remover" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}>
                          <Trash2 className="size-4" />
                        </IconBtn>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="grid gap-3 rounded-xl border border-line p-4">
          <div className="text-sm text-muted">Pagamento ao fornecedor</div>
          <Choice
            value={mode}
            onChange={setMode}
            options={[
              { value: "paid", label: "Já paguei" },
              { value: "payable", label: "A pagar (gera contas)" },
              { value: "none", label: "Não lançar no financeiro" },
            ]}
          />
          {mode === "paid" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Forma de pagamento">
                <Select value={method} onChange={(e) => setMethod(e.target.value as BillMethod)}>
                  {Object.entries(BILL_METHODS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              {method === "cash" && (
                <div className="self-end">
                  <Checkbox checked={fromCash} onChange={setFromCash} label="Tirei o dinheiro do caixa" hint="Lança uma sangria no caixa aberto." />
                </div>
              )}
            </div>
          )}
          {mode === "payable" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Parcelas">
                <Input
                  type="number"
                  min={1}
                  max={36}
                  value={installments}
                  onChange={(e) => setInstallments(Math.min(36, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                />
              </Field>
              <Field label="1º vencimento" hint={installments > 1 ? `${installments}× de ${formatMoney(Math.floor(total / installments))}, mensais` : undefined}>
                <Input type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} />
              </Field>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function PurchaseDetail({ purchase: p, onClose }: { purchase: Purchase; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [canceling, setCanceling] = useState(false);
  const [busy, setBusy] = useState(false);

  async function cancel() {
    setBusy(true);
    try {
      await post(`/api/purchases/${p.id}/cancel`, { reason });
      toast.success("Entrada cancelada: estoque devolvido");
      qc.invalidateQueries();
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Entrada de ${fmtDate(p.date)}`}
      footer={
        p.status === "done" &&
        (canceling ? (
          <>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo do cancelamento" className="flex-1" autoFocus />
            <Button variant="secondary" onClick={() => setCanceling(false)}>
              Voltar
            </Button>
            <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={cancel}>
              Confirmar cancelamento
            </Button>
          </>
        ) : (
          <Button variant="danger" onClick={() => setCanceling(true)}>
            Cancelar entrada
          </Button>
        ))
      }
    >
      <div className="grid gap-4 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="text-muted">Fornecedor:</span> {p.supplierName ?? "—"}
          </div>
          <div>
            <span className="text-muted">Nota:</span> {p.invoiceNumber ?? "—"}
          </div>
          <div>
            <span className="text-muted">Lançado por:</span> {p.userName ?? "—"}
          </div>
          <div>
            <span className="text-muted">Situação:</span> {p.status === "canceled" ? <Badge color="red">cancelada</Badge> : <PurchasePayBadge p={p} />}
          </div>
        </div>
        <table className="w-full">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1.5 font-medium">Produto</th>
              <th className="py-1.5 text-right font-medium">Qtd.</th>
              <th className="py-1.5 text-right font-medium">Custo</th>
              <th className="py-1.5 text-right font-medium">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {p.items.map((i) => (
              <tr key={i.id}>
                <td className="py-1.5">{i.productName}</td>
                <td className="py-1.5 text-right tabular">{i.quantity}</td>
                <td className="py-1.5 text-right tabular">{formatMoney(i.unitCost)}</td>
                <td className="py-1.5 text-right tabular">{formatMoney(i.unitCost * i.quantity)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-2" colSpan={3}>
                Total
              </td>
              <td className="py-2 text-right tabular">{formatMoney(p.total)}</td>
            </tr>
          </tbody>
        </table>
        {p.bills.length > 0 && (
          <div>
            <div className="mb-1 text-muted">Contas geradas (pague em Financeiro)</div>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {p.bills.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>
                    {b.description} · vence {fmtDate(b.dueDate)}
                  </span>
                  <span className="flex items-center gap-2">
                    <Money value={b.amount} />
                    <Badge color={b.status === "paid" ? "green" : b.status === "canceled" ? "red" : "amber"}>
                      {b.status === "paid" ? "paga" : b.status === "canceled" ? "cancelada" : "em aberto"}
                    </Badge>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
