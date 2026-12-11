import { formatMoney } from "@acao/core";
import { Minus, Plus, Search, ShoppingCart, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { CustomerPicker } from "../components/CustomerPicker";
import { PaymentPicker, usePayments } from "../components/PaymentPicker";
import { Button, Field, Input, Modal, Money, MoneyInput } from "../components/ui";
import { post, uuid } from "../lib/api";
import { useAction, useProducts } from "../lib/queries";
import type { Customer, Product } from "../lib/types";

interface CartLine {
  product: Product;
  quantity: number;
}

export function SaleModal({ onClose }: { onClose: () => void }) {
  const { data: products = [] } = useProducts();
  const [q, setQ] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [discount, setDiscount] = useState(0);
  const [saleId] = useState(uuid);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter((p) => p.active && (!t || p.name.toLowerCase().includes(t) || p.barcode === t));
  }, [products, q]);

  const subtotal = cart.reduce((s, l) => s + l.product.price * l.quantity, 0);
  const total = Math.max(0, subtotal - Math.min(discount, subtotal));
  const pay = usePayments(total);

  function add(p: Product) {
    setCart((c) => {
      const i = c.findIndex((l) => l.product.id === p.id);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      return [...c, { product: p, quantity: 1 }];
    });
  }
  const setQty = (id: string, qty: number) =>
    setCart((c) => (qty <= 0 ? c.filter((l) => l.product.id !== id) : c.map((l) => (l.product.id === id ? { ...l, quantity: qty } : l))));

  const sell = useAction(
    () =>
      post("/api/sales", {
        id: saleId,
        customerId: customer?.id ?? null,
        items: cart.map((l) => ({ id: uuid(), productId: l.product.id, quantity: l.quantity })),
        discount,
        payments: pay.payload(),
      }),
    "Venda registrada",
  );

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <ShoppingCart className="size-5" /> Venda balcão
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="success"
            size="lg"
            disabled={cart.length === 0 || pay.remaining !== 0 || (pay.usesAccount && !customer)}
            loading={sell.isPending}
            onClick={() => sell.mutate(undefined, { onSuccess: onClose })}
          >
            Confirmar {formatMoney(total)}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto ou código de barras" className="pl-9" />
          </div>
          {list.length === 0 && <p className="text-muted">Nenhum produto. Cadastre em Cadastros › Produtos.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {list.map((p) => (
              <button
                key={p.id}
                onClick={() => add(p)}
                className="flex flex-col items-start gap-1 rounded-xl border border-line bg-panel-2 p-3 text-left hover:border-brand-2"
              >
                <span className="font-medium">{p.name}</span>
                <Money value={p.price} className="text-emerald-300" />
                <span className={`text-xs ${p.stock <= p.minStock ? "text-amber-300" : "text-muted"}`}>Estoque: {p.stock}</span>
              </button>
            ))}
          </div>
        </div>

        <aside className="grid content-start gap-4 rounded-2xl border border-line bg-panel-2/40 p-4">
          <h3 className="font-semibold">Carrinho</h3>
          {cart.length === 0 ? (
            <p className="text-sm text-muted">Toque nos produtos para adicionar.</p>
          ) : (
            <ul className="grid gap-2">
              {cart.map((l) => (
                <li key={l.product.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate">{l.product.name}</span>
                  <span className="flex items-center gap-1">
                    <button className="grid size-7 place-items-center rounded-lg bg-panel hover:bg-line" onClick={() => setQty(l.product.id, l.quantity - 1)} aria-label="Menos">
                      {l.quantity === 1 ? <Trash2 className="size-3.5" /> : <Minus className="size-3.5" />}
                    </button>
                    <span className="w-6 text-center tabular">{l.quantity}</span>
                    <button className="grid size-7 place-items-center rounded-lg bg-panel hover:bg-line" onClick={() => setQty(l.product.id, l.quantity + 1)} aria-label="Mais">
                      <Plus className="size-3.5" />
                    </button>
                  </span>
                  <Money value={l.product.price * l.quantity} className="w-20 text-right" />
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">Desconto</span>
            <div className="w-32">
              <MoneyInput value={discount} onChange={setDiscount} />
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <span className="text-lg font-semibold">Total</span>
            <Money value={total} className="text-2xl font-bold text-emerald-300" />
          </div>
          <Field label="Cliente (opcional)">
            <CustomerPicker value={customer} onChange={setCustomer} />
          </Field>
          {cart.length > 0 && <PaymentPicker due={total} state={pay} hasCustomer={!!customer} />}
        </aside>
      </div>
    </Modal>
  );
}
