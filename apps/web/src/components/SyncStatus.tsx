import { CloudUpload, Download, RefreshCw, TriangleAlert, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { flush } from "../lib/api";
import { checkForUpdate, openExternal, type AppRelease } from "../lib/native";
import { outbox } from "../lib/offline";
import { useOutbox } from "../lib/queries";
import { Button, Modal } from "./ui";

/** Faixa no topo: sem conexão, operações aguardando envio e envios que falharam. */
export function SyncStatus({ online }: { online: boolean }) {
  const { pending, failed } = useOutbox();
  const [showFailed, setShowFailed] = useState(false);
  const [sending, setSending] = useState(false);

  async function sendNow() {
    setSending(true);
    try {
      await flush();
      if (!outbox.pending().length) toast.success("Tudo sincronizado");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {(!online || pending.length > 0) && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-500 px-3 py-1.5 text-sm font-medium text-black">
          {!online ? <WifiOff className="size-4" /> : <CloudUpload className="size-4" />}
          {!online ? "Sem conexão: modo offline." : "Conexão de volta."}
          {pending.length > 0 && (
            <>
              <span>
                {pending.length} operação(ões) aguardando envio
                {!online && " (são enviadas sozinhas quando a internet voltar)"}
              </span>
              {online && (
                <button onClick={sendNow} disabled={sending} className="inline-flex items-center gap-1 underline">
                  <RefreshCw className={`size-3.5 ${sending ? "animate-spin" : ""}`} /> enviar agora
                </button>
              )}
            </>
          )}
        </div>
      )}
      {failed.length > 0 && (
        <button
          onClick={() => setShowFailed(true)}
          className="flex items-center justify-center gap-2 bg-red-600 px-3 py-1.5 text-sm font-medium text-white"
        >
          <TriangleAlert className="size-4" /> {failed.length} operação(ões) feitas offline não foram aceitas pelo servidor. Toque para ver.
        </button>
      )}
      <Modal open={showFailed} onClose={() => setShowFailed(false)} title="Operações não sincronizadas" size="lg">
        <p className="mb-3 text-sm text-muted">
          Estas operações foram feitas sem internet e o servidor recusou ao enviar (por exemplo, a TV já tinha sido fechada em outro aparelho). Confira e refaça
          o que for preciso.
        </p>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {failed.map((op) => (
            <li key={op.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div>
                <div className="font-medium">
                  {op.label} · {new Date(op.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                </div>
                <div className="text-red-300">{op.error}</div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => { outbox.retryFailed(op.id); void flush(); }}>
                  Tentar de novo
                </Button>
                <Button size="sm" variant="ghost" onClick={() => outbox.discardFailed(op.id)}>
                  Descartar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}

/** No app Android: avisa quando há versão nova publicada no site. */
export function UpdateBanner() {
  const [rel, setRel] = useState<AppRelease | null>(null);
  useEffect(() => {
    const check = () => void checkForUpdate().then(setRel);
    check();
    const t = setInterval(check, 30 * 60_000);
    return () => clearInterval(t);
  }, []);
  if (!rel) return null;
  return (
    <button
      onClick={() => openExternal(rel.url)}
      className="flex items-center justify-center gap-2 bg-brand px-3 py-2 text-sm font-medium text-white"
    >
      <Download className="size-4" /> Nova versão do app ({rel.versionName}). Toque para baixar e instalar.
    </button>
  );
}
