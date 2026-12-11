import {
  computeBill,
  elapsedMinutes,
  formatClock,
  formatMinutes,
  PAYMENT_METHODS,
  prepayQuote,
  sessionState,
  type PaymentMethod,
} from "@acao/core";
import { ArrowRightLeft, Baby, Ban, Clock, CupSoda, Gamepad2, PlugZap, Plus, Receipt, Search, Trash2, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge, Button, Choice, Field, Input, Modal, Money, MoneyInput, Select, Stepper } from "../components/ui";
import { del, patch, post, uuid } from "../lib/api";
import { useAction, useAddons, useGames, useProducts } from "../lib/queries";
import { useAuth } from "../lib/session";
import type { Board, BoardStation, Session } from "../lib/types";
import { CloseModal } from "./CloseModal";

type Sub = null | "item" | "addon" | "extend" | "pay" | "transfer" | "cancel" | "close";

export function SessionPanel({ station, board, now, onClose }: { station: BoardStation | null; board: Board; now: number; onClose: () => void }) {
  const session = station?.session ?? null;
  const [sub, setSub] = useState<Sub>(null);
  const { data: games = [] } = useGames();

  const edit = useAction((body: Record<string, unknown>) => patch(`/api/sessions/${session!.id}`, body));
  const removeItem = useAction((id: string) => del(`/api/sessions/${session!.id}/items/${id}`), "Item removido");
  const removeAddon = useAction((id: string) => del(`/api/sessions/${session!.id}/addons/${id}`), "Adicional removido");

  if (!station || !session) return null;

  const started = new Date(session.startedAt).getTime();
  const state = sessionState({ ...session, startedAt: started }, now, {
    warnBeforeMinutes: board.settings.warnBeforeMinutes,
    extraEveryMinutes: board.settings.extraAlertEveryMinutes,
  });
  const endAt = session.plannedMinutes ? started + session.plannedMinutes * 60_000 : null;
  const partial = computeBill({
    mode: session.mode,
    elapsedMinutes: elapsedMinutes(started, now),
    plannedMinutes: session.plannedMinutes,
    chargeExtra: false,
    price30: session.price30,
    priceHour: session.priceHour,
    addons: session.addons,
    items: session.items,
    paid: session.payments.reduce((s, p) => s + p.amount, 0),
  });

  const sessionGames = games.filter((g) => g.active && (!g.consoleTypeId || g.consoleTypeId === station.consoleTypeId));

  return (
    <>
      <Modal
        open={sub !== "close"}
        onClose={onClose}
        size="xl"
        title={
          <span className="flex items-center gap-2">
            {station.name} <span className="text-muted">· {station.consoleType.name}</span>
          </span>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setSub("cancel")} className="mr-auto text-red-300">
              <Ban className="size-4" /> Cancelar sessão
            </Button>
            <Button variant="secondary" onClick={() => setSub("transfer")}>
              <ArrowRightLeft className="size-4" /> Trocar TV
            </Button>
            <Button variant="success" size="lg" onClick={() => setSub("close")}>
              <Receipt className="size-5" /> Fechar conta
            </Button>
          </>
        }
      >
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <div className="grid content-start gap-5">
            {/* Tempo */}
            <div className="grid gap-3 rounded-2xl border border-line bg-panel-2/50 p-4 sm:grid-cols-2">
              <div>
                <div className="text-sm text-muted">{session.mode === "fixed" ? (state === "overtime" ? "Tempo extra" : "Restante") : "Tempo de jogo"}</div>
                <div
                  className={`tabular text-4xl font-bold ${state === "overtime" ? "text-red-400" : state === "ending" ? "text-amber-300" : "text-white"}`}
                >
                  {endAt ? formatClock(Math.abs(endAt - now)) : formatClock(now - started)}
                </div>
                <div className="mt-1 text-sm text-muted">
                  Início {new Date(started).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  {endAt && <> · Fim {new Date(endAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</>}
                </div>
              </div>
              <div className="flex flex-wrap content-start items-start justify-end gap-2">
                {session.mode === "fixed" ? <Badge color="violet">Definido: {formatMinutes(session.plannedMinutes ?? 0)}</Badge> : <Badge color="blue">Tempo livre</Badge>}
                {session.mode === "fixed" && (
                  <Button size="sm" variant="secondary" onClick={() => setSub("extend")}>
                    <Clock className="size-4" /> Aumentar tempo
                  </Button>
                )}
              </div>
            </div>

            {/* Quem / o quê */}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Cliente">
                <div className="flex h-10 items-center gap-2 rounded-xl border border-line bg-panel-2 px-3">
                  <span className="truncate">{session.customerName ?? (session.nickname ? `"${session.nickname}"` : "Indefinido")}</span>
                  {session.customerIsChild && <Baby className="size-4 shrink-0 text-amber-300" />}
                </div>
              </Field>
              <Field label="Jogo">
                <Select value={session.gameId ?? ""} onChange={(e) => edit.mutate({ gameId: e.target.value || null })}>
                  <option value="">Não informado</option>
                  {sessionGames.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Controles">
                <Stepper value={session.controllers} onChange={(v) => edit.mutate({ controllers: v })} max={8} />
              </Field>
            </div>

            {/* Consumo */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-semibold">
                  <CupSoda className="size-4" /> Consumo
                </h3>
                <Button size="sm" onClick={() => setSub("item")}>
                  <Plus className="size-4" /> Lançar
                </Button>
              </div>
              {session.items.length === 0 ? (
                <p className="text-sm text-muted">Nenhum consumo.</p>
              ) : (
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {session.items.map((it) => (
                    <li key={it.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span>
                        {it.quantity}× {it.name}
                      </span>
                      <span className="flex items-center gap-2">
                        <Money value={it.unitPrice * it.quantity} />
                        <button className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-red-300" onClick={() => removeItem.mutate(it.id)} aria-label="Remover">
                          <Trash2 className="size-4" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Adicionais */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-semibold">
                  <PlugZap className="size-4" /> Adicionais
                </h3>
                <Button size="sm" variant="secondary" onClick={() => setSub("addon")}>
                  <Plus className="size-4" /> Incluir
                </Button>
              </div>
              {session.addons.length === 0 ? (
                <p className="text-sm text-muted">Nenhum adicional.</p>
              ) : (
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {session.addons.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span>
                        {a.quantity}× {a.name}{" "}
                        <span className="text-sm text-muted">
                          (<Money value={a.unitPrice} /> {a.chargeType === "hourly" ? `/h${a.proportional ? ", proporcional" : ""}` : "fixo"}
                          {a.addedAfterMinutes > 0 && `, desde ${formatMinutes(a.addedAfterMinutes)}`})
                        </span>
                      </span>
                      <button className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-red-300" onClick={() => removeAddon.mutate(a.id)} aria-label="Remover">
                        <Trash2 className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Resumo */}
          <aside className="grid content-start gap-3 rounded-2xl border border-line bg-panel-2/40 p-4">
            <h3 className="font-semibold">Parcial agora</h3>
            <div className="grid gap-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted">Tempo ({formatMinutes(partial.billedMinutes)})</span>
                <Money value={partial.timeTotal} />
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Adicionais</span>
                <Money value={partial.addonsTotal} />
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Consumo</span>
                <Money value={partial.itemsTotal} />
              </div>
              <div className="my-1 border-t border-line" />
              <div className="flex justify-between font-semibold">
                <span>Total</span>
                <Money value={partial.total} />
              </div>
              <div className="flex justify-between text-muted">
                <span>Já pago</span>
                <Money value={partial.paid} />
              </div>
            </div>
            <div className="rounded-xl bg-panel p-3 text-center">
              <div className="text-sm text-muted">Em aberto</div>
              <Money value={partial.due} className="text-2xl font-bold" />
            </div>
            {session.mode === "fixed" && partial.extraMinutes > 0 && (
              <p className="text-xs text-amber-300">+{formatMinutes(partial.extraMinutes)} de extra (cobrado só se marcado no fechamento).</p>
            )}
            <Button variant="secondary" onClick={() => setSub("pay")}>
              <Wallet className="size-4" /> Receber adiantado
            </Button>
            {session.payments.length > 0 && (
              <ul className="grid gap-1 text-sm">
                {session.payments.map((p) => (
                  <li key={p.id} className="flex justify-between text-muted">
                    <span>{PAYMENT_METHODS[p.method]}</span>
                    <Money value={p.amount} />
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted">Aberto por {session.openedByName ?? "—"}</p>
          </aside>
        </div>
      </Modal>

      {sub === "item" && <AddItem session={session} onClose={() => setSub(null)} />}
      {sub === "addon" && <AddAddon session={session} onClose={() => setSub(null)} />}
      {sub === "extend" && <Extend session={session} station={station} onClose={() => setSub(null)} />}
      {sub === "pay" && <Prepay session={session} onClose={() => setSub(null)} />}
      {sub === "transfer" && <Transfer session={session} board={board} onClose={() => setSub(null)} />}
      {sub === "cancel" && <Cancel session={session} onClose={() => setSub(null)} onDone={onClose} />}
      {sub === "close" && <CloseModal session={session} settings={board.settings} now={now} onClose={() => setSub(null)} onDone={onClose} />}
    </>
  );
}

function AddItem({ session, onClose }: { session: Session; onClose: () => void }) {
  const { data: products = [] } = useProducts();
  const [q, setQ] = useState("");
  const [qty, setQty] = useState(1);
  const add = useAction((productId: string) => post(`/api/sessions/${session.id}/items`, { id: uuid(), productId, quantity: qty }), "Consumo lançado");

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter((p) => p.active && (!t || p.name.toLowerCase().includes(t) || p.barcode === t));
  }, [products, q]);

  return (
    <Modal open onClose={onClose} title="Lançar consumo" size="lg">
      <div className="mb-4 flex gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto ou código de barras" className="pl-9" />
        </div>
        <Stepper value={qty} onChange={setQty} />
      </div>
      {list.length === 0 && <p className="text-muted">Nenhum produto. Cadastre em Cadastros › Produtos.</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {list.map((p) => (
          <button
            key={p.id}
            disabled={add.isPending}
            onClick={() => add.mutate(p.id, { onSuccess: onClose })}
            className="flex flex-col items-start gap-1 rounded-xl border border-line bg-panel-2 p-3 text-left hover:border-brand-2 disabled:opacity-50"
          >
            <span className="font-medium">{p.name}</span>
            <Money value={p.price} className="text-emerald-300" />
            <span className={`text-xs ${p.stock <= p.minStock ? "text-amber-300" : "text-muted"}`}>Estoque: {p.stock}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function AddAddon({ session, onClose }: { session: Session; onClose: () => void }) {
  const { data: addons = [] } = useAddons();
  const [qty, setQty] = useState(1);
  const [proportional, setProportional] = useState<Record<string, boolean>>({});
  const add = useAction(
    (addonId: string) => {
      const a = addons.find((x) => x.id === addonId)!;
      return post(`/api/sessions/${session.id}/addons`, {
        id: uuid(),
        addonId,
        quantity: qty,
        proportional: proportional[addonId] ?? a.proportionalDefault,
      });
    },
    "Adicional incluído",
  );
  return (
    <Modal open onClose={onClose} title="Incluir adicional">
      <div className="mb-4 flex items-center gap-3">
        <span className="text-muted">Quantidade</span>
        <Stepper value={qty} onChange={setQty} max={8} />
      </div>
      <div className="grid gap-2">
        {addons
          .filter((a) => a.active)
          .map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel-2 p-3">
              <div>
                <div className="font-medium">{a.name}</div>
                <div className="text-sm text-muted">
                  <Money value={a.price} /> {a.chargeType === "hourly" ? "por hora (conta a partir de agora)" : "valor fixo"}
                </div>
                {a.chargeType === "hourly" && (
                  <label className="mt-1 flex items-center gap-2 text-sm text-muted">
                    <input
                      type="checkbox"
                      className="size-4 accent-violet-500"
                      checked={proportional[a.id] ?? a.proportionalDefault}
                      onChange={(e) => setProportional({ ...proportional, [a.id]: e.target.checked })}
                    />
                    Proporcional em 30 min
                  </label>
                )}
              </div>
              <Button size="sm" loading={add.isPending} onClick={() => add.mutate(a.id, { onSuccess: onClose })}>
                Incluir
              </Button>
            </div>
          ))}
      </div>
    </Modal>
  );
}

function PayFields({
  method,
  setMethod,
  hasCustomer,
}: {
  method: PaymentMethod;
  setMethod: (m: PaymentMethod) => void;
  hasCustomer: boolean;
}) {
  return (
    <Choice
      value={method}
      onChange={setMethod}
      options={(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => ({
        value: m,
        label: PAYMENT_METHODS[m],
        disabled: m === "account" && !hasCustomer,
      }))}
    />
  );
}

function Extend({ session, station, onClose }: { session: Session; station: BoardStation; onClose: () => void }) {
  const [minutes, setMinutes] = useState(30);
  const [payNow, setPayNow] = useState<"later" | "paid">("later");
  const [method, setMethod] = useState<PaymentMethod>("pix");
  const ct = station.consoleType;
  const current = session.plannedMinutes ?? 0;
  // Diferença entre o valor do tempo novo e do atual (ex.: 1h → 1h30 = só a diferença).
  const diff =
    prepayQuote({ plannedMinutes: current + minutes, price30: session.price30, priceHour: session.priceHour, addons: session.addons }) -
    prepayQuote({ plannedMinutes: current, price30: session.price30, priceHour: session.priceHour, addons: session.addons });
  const extend = useAction(
    () =>
      post(`/api/sessions/${session.id}/extend`, {
        minutes,
        payments: payNow === "paid" && diff > 0 ? [{ id: uuid(), method, amount: diff }] : [],
      }),
    "Tempo aumentado",
  );
  return (
    <Modal
      open
      onClose={onClose}
      title="Aumentar tempo"
      footer={
        <Button loading={extend.isPending} onClick={() => extend.mutate(undefined, { onSuccess: onClose })}>
          Aumentar {formatMinutes(minutes)}
        </Button>
      }
    >
      <div className="grid gap-4">
        <Choice value={minutes} onChange={setMinutes} options={[15, 30, 60, 90, 120].map((m) => ({ value: m, label: `+${formatMinutes(m)}` }))} />
        <p className="text-muted">
          {formatMinutes(current)} → <strong className="text-white">{formatMinutes(current + minutes)}</strong> no {ct.name}
        </p>
        <div className="flex items-center justify-between rounded-xl border border-line p-3">
          <span>Valor a mais</span>
          <Money value={diff} className="text-xl font-bold" />
        </div>
        <Choice
          value={payNow}
          onChange={setPayNow}
          options={[
            { value: "later", label: "A receber" },
            { value: "paid", label: "Pago agora" },
          ]}
        />
        {payNow === "paid" && <PayFields method={method} setMethod={setMethod} hasCustomer={!!session.customerId} />}
      </div>
    </Modal>
  );
}

function Prepay({ session, onClose }: { session: Session; onClose: () => void }) {
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>("pix");
  const pay = useAction(() => post(`/api/sessions/${session.id}/payments`, { payments: [{ id: uuid(), method, amount }] }), "Pagamento registrado");
  return (
    <Modal
      open
      onClose={onClose}
      title="Receber adiantado"
      footer={
        <Button disabled={amount <= 0} loading={pay.isPending} onClick={() => pay.mutate(undefined, { onSuccess: onClose })}>
          Registrar
        </Button>
      }
    >
      <div className="grid gap-4">
        <Field label="Valor">
          <MoneyInput autoFocus value={amount} onChange={setAmount} />
        </Field>
        <PayFields method={method} setMethod={setMethod} hasCustomer={!!session.customerId} />
        <p className="text-sm text-muted">O valor é descontado no fechamento da conta.</p>
      </div>
    </Modal>
  );
}

function Transfer({ session, board, onClose }: { session: Session; board: Board; onClose: () => void }) {
  const free = board.stations.filter((s) => !s.session);
  const move = useAction((stationId: string) => post(`/api/sessions/${session.id}/transfer`, { stationId }), "Sessão transferida");
  return (
    <Modal open onClose={onClose} title={`Trocar ${session.stationName} para…`}>
      {free.length === 0 && <p className="text-muted">Nenhuma TV livre.</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {free.map((s) => (
          <button
            key={s.id}
            onClick={() => move.mutate(s.id, { onSuccess: onClose })}
            className="flex flex-col items-center gap-1 rounded-xl border border-line bg-panel-2 p-3 hover:border-brand-2"
          >
            <Gamepad2 className="size-5 text-muted" />
            <span className="font-medium">{s.name}</span>
            <span className="text-xs text-muted">{s.consoleType.name}</span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted">O tempo continua contando e o preço da abertura é mantido.</p>
    </Modal>
  );
}

function Cancel({ session, onClose, onDone }: { session: Session; onClose: () => void; onDone: () => void }) {
  const { isManager } = useAuth();
  const [reason, setReason] = useState("");
  const cancel = useAction(() => post(`/api/sessions/${session.id}/cancel`, { reason }), "Sessão cancelada");
  return (
    <Modal
      open
      onClose={onClose}
      title="Cancelar sessão"
      footer={
        <Button
          variant="danger"
          disabled={reason.trim().length < 3}
          loading={cancel.isPending}
          onClick={() =>
            cancel.mutate(undefined, {
              onSuccess: () => {
                onClose();
                onDone();
              },
            })
          }
        >
          Cancelar sessão
        </Button>
      }
    >
      <div className="grid gap-3">
        <p className="text-muted">
          Use só quando a TV foi liberada por engano. Nada é cobrado e fica registrado no log.
          {!isManager && " Atendente: só até 10 min e sem consumo ou pagamento."}
        </p>
        <Field label="Motivo">
          <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: liberei a TV errada" />
        </Field>
      </div>
    </Modal>
  );
}
