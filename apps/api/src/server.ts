import fs from "node:fs";
import path from "node:path";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { env } from "./env";
import { HttpError } from "./http";
import { attachRealtime } from "./realtime";
import { authRoutes } from "./routes/auth";
import { cashRoutes } from "./routes/cash";
import { catalogRoutes } from "./routes/catalog";
import { financeRoutes } from "./routes/finance";
import { reportRoutes } from "./routes/reports";
import { sessionRoutes } from "./routes/sessions";
import { stockRoutes } from "./routes/stock";
import { seed } from "./seed";

const app = Fastify({ logger: { level: env.NODE_ENV === "production" ? "info" : "warn" }, trustProxy: true });

await app.register(cors, { origin: true });
await app.register(jwt, { secret: env.JWT_SECRET });

app.setErrorHandler((err, req, reply) => {
  if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
  const status = (err as { statusCode?: number }).statusCode;
  if (status && status < 500) return reply.code(status).send({ error: (err as Error).message });
  req.log.error(err);
  return reply.code(500).send({ error: "Erro interno. Tente novamente." });
});

app.get("/api/health", async () => ({ ok: true, time: Date.now() }));

/**
 * Versão do app Android: o GitHub Actions publica cada APK como uma release "app-v<número>".
 * O app consulta aqui para saber se precisa atualizar; /app/download baixa a última.
 */
const APP_REPO = process.env.APP_REPO ?? "thastro-git/acao-games";
type AppRelease = { versionCode: number; versionName: string; url: string; notes?: string } | null;
let releaseCache: { at: number; value: AppRelease } | null = null;

async function latestRelease(): Promise<AppRelease> {
  if (releaseCache && Date.now() - releaseCache.at < 5 * 60_000) return releaseCache.value;
  let value: AppRelease = null;
  try {
    const res = await fetch(`https://api.github.com/repos/${APP_REPO}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "acao-games-server" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const r = (await res.json()) as { tag_name: string; name: string; body?: string; assets: { name: string; browser_download_url: string }[] };
      const apk = r.assets.find((a) => a.name.endsWith(".apk"));
      const code = Number(/(\d+)$/.exec(r.tag_name)?.[1]);
      value = apk && code ? { versionCode: code, versionName: r.name || r.tag_name, url: apk.browser_download_url, notes: r.body } : null;
    }
  } catch {
    /* tenta o caminho alternativo abaixo */
  }
  // Sem a API (limite de consultas do GitHub por IP): descobre a última versão pelo redirecionamento da página.
  if (!value) {
    try {
      const res = await fetch(`https://github.com/${APP_REPO}/releases/latest`, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      const tag = /\/tag\/([^/?#]+)/.exec(res.headers.get("location") ?? "")?.[1];
      const code = Number(/(\d+)$/.exec(tag ?? "")?.[1]);
      if (tag && code) {
        value = { versionCode: code, versionName: `App 1.0.${code}`, url: `https://github.com/${APP_REPO}/releases/download/${tag}/acao-games.apk` };
      }
    } catch {
      /* GitHub fora do ar */
    }
  }
  value ??= releaseCache?.value ?? null;
  // Resultado vazio é guardado só por 1 minuto, para não ficar "sem versão" à toa.
  releaseCache = { at: value ? Date.now() : Date.now() - 4 * 60_000, value };
  return value;
}

app.get("/api/app/version", async () => latestRelease());
app.get("/app/download", async (_req, reply) => {
  const r = await latestRelease();
  if (!r) return reply.code(404).send({ error: "Nenhuma versão do app publicada ainda." });
  return reply.redirect(r.url);
});

await app.register(authRoutes);
await app.register(catalogRoutes);
await app.register(sessionRoutes);
await app.register(cashRoutes);
await app.register(stockRoutes);
await app.register(financeRoutes);
await app.register(reportRoutes);

// Em produção a API também serve o site (build do apps/web).
const webDist = path.resolve(env.WEB_DIST);
if (fs.existsSync(webDist)) {
  await app.register(fastifyStatic, { root: webDist, wildcard: false });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "Rota não encontrada" });
    return reply.sendFile("index.html");
  });
}

await seed();
attachRealtime(app.server);
await app.listen({ port: env.PORT, host: "0.0.0.0" });
console.log(`Ação Games API em http://localhost:${env.PORT}`);
