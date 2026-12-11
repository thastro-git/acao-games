import { Gamepad2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button, Field, Input } from "../components/ui";
import { useAuth } from "../lib/session";

export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(username, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-full place-items-center bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,.25),transparent_60%)] p-4">
      <form onSubmit={submit} className="grid w-full max-w-sm gap-5 rounded-2xl border border-line bg-panel p-6 shadow-2xl">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="grid size-14 place-items-center rounded-2xl bg-brand shadow-lg shadow-brand/40">
            <Gamepad2 className="size-8" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">Ação Games</h1>
            <p className="text-sm text-muted">Entre para começar</p>
          </div>
        </div>
        <Field label="Usuário">
          <Input autoFocus autoCapitalize="none" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label="Senha">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-red-400">{error}</p>}
        <Button type="submit" size="lg" loading={loading}>
          Entrar
        </Button>
      </form>
    </div>
  );
}
