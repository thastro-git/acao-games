import { formatMinutes, PAYMENT_METHODS, prepayQuote, type PaymentMethod } from "@acao/core";
import { Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CustomerPicker } from "../components/CustomerPicker";
import { Button, Choice, Field, Input, Modal, Money, Select, Stepper } from "../components/ui";
import { post, uuid } from "../lib/api";
import { useAction, useAddons, useGames } from "../lib/queries";
import type { BoardStation, Customer } from "../lib/types";

const PRESETS = [30, 60, 90, 120, 180];

interface AddonPick {
  quantity: number;
  proportional: boolean;
}

export function OpenSessionModal({ station, onClose }: { station: BoardStation | null; onClose: () => void }) {
  const { data: games = [] } = useGames();
  const { data: addons = [] } = useAddons();

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [nickname, setNickname] = useState("");
  const [gameId, setGameId] = useState("");
  const [controllers, setControllers] = useState(1);
  const [mode, setMode] = useState<"open" | "fixed">("open");
  const [planned, setPlanned] = useState(60);
  const [customMinutes, setCustomMinutes] = useState("");
  const [picked, setPicked] = useState<Record<string, AddonPick>>({});
  const [payNow, setPayNow] = useState<"paid" | "later">("later");
  const [method, setMethod] = useState<PaymentMethod>("pix");

  useEffect(() => {
    if (!station) return;
    setCustomer(null);
    setNickname("");
    setGameId("");
    setControllers(1);
    setMode("open");
    setPlanned(60);
    setCustomMinutes("");
    setPicked({});
    setPayNow("later");
    setMethod("pix");
  }, [station]);

  const ct = station?.consoleType;
  const availableGames = games.filter((g) => g.active && (!g.consoleTypeId || g.consoleTypeId === ct?.id));
  const activeAddons = addons.filter((a) => a.active);
  const minutes = customMinutes ? Number(customMinutes) || 0 : planned;

  const addonLines = useMemo(
    () =>
      Object.entries(picked).map(([addonId, p]) => {
        const a = addons.find((x) => x.id === addonId)!;
        return { addonId, chargeType: a.chargeType, unitPrice: a.price, quantity: p.quantity, proportional: p.proportional };
      }),
    [picked, addons],
  );

  const quote =
    ct && mode === "fixed" && minutes > 0
      ? prepayQuote({ plannedMinutes: minutes, price30: ct.price30, priceHour: ct.priceHour, addons: addonLines })
      : 0;

  const open = useAction(
    () =>
      post("/api/sessions", {
        id: uuid(),
        stationId: station!.id,
        customerId: customer?.id ?? null,
        nickname: customer ? null : nickname || null,
        gameId: gameId || null,
        controllers,
        mode,
        plannedMinutes: mode === "fixed" ? minutes : null,
        addons: addonLines.map((a) => ({ id: uuid(), addonId: a.addonId, quantity: a.quantity, proportional: a.proportional })),
        payments: mode === "fixed" && payNow === "paid" && quote > 0 ? [{ id: uuid(), method, amount: quote }] : [],
      }),
    `${station?.name} liberada`,
  );

  const priceMissing = ct && (ct.price30 === 0 || ct.priceHour === 0);
  const invalid = mode === "fixed" && minutes <= 0;
  const accountBlocked = method === "account" && !customer;

  return (
    <Modal
      open={!!station}
      onClose={onClose}
      size="lg"
      title={
        <span>
          Liberar {station?.name} <span className="text-muted">· {ct?.name}</span>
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
            loading={open.isPending}
            disabled={invalid || (payNow === "paid" && mode === "fixed" && accountBlocked)}
            onClick={() => open.mutate(undefined, { onSuccess: onClose })}
          >
            <Play className="size-5" /> Iniciar
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {priceMissing && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
            O preço do {ct?.name} ainda não foi configurado (Cadastros › Consoles e preços).
          </div>
        )}

        <Field label="Cliente" hint={!customer && "Opcional. Sem cliente, o tempo não entra no histórico de ninguém."}>
          <CustomerPicker value={customer} onChange={setCustomer} />
        </Field>
        {!customer && (
          <Field label="Apelido (só para identificar agora)">
            <Input value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="Ex.: menino de camisa azul" />
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <Field label="Jogo">
            <Select value={gameId} onChange={(e) => setGameId(e.target.value)}>
              <option value="">Não informado</option>
              {availableGames.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Controles">
            <Stepper value={controllers} onChange={setControllers} min={1} max={8} />
          </Field>
        </div>

        <Field label="Tempo">
          <Choice
            value={mode}
            onChange={setMode}
            options={[
              { value: "open", label: "Tempo livre" },
              { value: "fixed", label: "Tempo definido" },
            ]}
          />
        </Field>

        {mode === "fixed" && (
          <div className="grid gap-3 rounded-xl border border-line bg-panel-2/50 p-4">
            <Choice
              value={customMinutes ? -1 : planned}
              onChange={(v) => {
                setPlanned(v);
                setCustomMinutes("");
              }}
              options={PRESETS.map((m) => ({ value: m, label: formatMinutes(m) }))}
            />
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                placeholder="Outro (minutos)"
                className="max-w-44"
              />
              <span className="text-sm text-muted">min</span>
            </div>
          </div>
        )}

        {activeAddons.length > 0 && (
          <Field label="Adicionais">
            <div className="grid gap-2">
              {activeAddons.map((a) => {
                const p = picked[a.id];
                return (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel-2 p-3">
                    <label className="flex cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        className="size-5 accent-violet-500"
                        checked={!!p}
                        onChange={(e) =>
                          setPicked((cur) => {
                            const next = { ...cur };
                            if (e.target.checked) next[a.id] = { quantity: 1, proportional: a.proportionalDefault };
                            else delete next[a.id];
                            return next;
                          })
                        }
                      />
                      <span>
                        <span className="font-medium">{a.name}</span>
                        <span className="block text-sm text-muted">
                          <Money value={a.price} /> {a.chargeType === "hourly" ? "por hora" : "valor fixo"}
                        </span>
                      </span>
                    </label>
                    {p && (
                      <div className="flex items-center gap-3">
                        {a.chargeType === "hourly" && (
                          <label className="flex items-center gap-2 text-sm text-muted">
                            <input
                              type="checkbox"
                              className="size-4 accent-violet-500"
                              checked={p.proportional}
                              onChange={(e) => setPicked((cur) => ({ ...cur, [a.id]: { ...p, proportional: e.target.checked } }))}
                            />
                            Proporcional em 30 min
                          </label>
                        )}
                        <Stepper value={p.quantity} onChange={(q) => setPicked((cur) => ({ ...cur, [a.id]: { ...p, quantity: q } }))} max={8} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Field>
        )}

        {mode === "fixed" && (
          <div className="grid gap-3 rounded-xl border border-line p-4">
            <div className="flex items-center justify-between">
              <span className="text-muted">Valor de {formatMinutes(minutes)}</span>
              <Money value={quote} className="text-2xl font-bold" />
            </div>
            <Choice
              value={payNow}
              onChange={setPayNow}
              options={[
                { value: "later", label: "A receber (no fechamento)" },
                { value: "paid", label: "Pago agora" },
              ]}
            />
            {payNow === "paid" && (
              <>
                <Choice
                  value={method}
                  onChange={setMethod}
                  options={(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => ({
                    value: m,
                    label: PAYMENT_METHODS[m],
                    disabled: m === "account" && !customer,
                  }))}
                />
                {method === "account" && !customer && <p className="text-sm text-amber-300">Selecione um cliente para lançar na conta.</p>}
              </>
            )}
          </div>
        )}
        {mode === "open" && (
          <p className="rounded-xl border border-line bg-panel-2/50 p-3 text-sm text-muted">
            Tempo livre: a conta é fechada na saída, em blocos de 30 min (sempre arredondando para cima).
          </p>
        )}
      </div>
    </Modal>
  );
}
