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

/** Versão do app Android: o APK consulta aqui para saber se precisa atualizar. */
app.get("/api/app/version", async () => {
  const file = path.resolve("public/app/version.json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  return { version: null };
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
