import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(3333),
  DATABASE_URL: z.string().optional(),
  JWT_SECRET: z.string().min(16).default("dev-secret-troque-em-producao"),
  /** Senha do primeiro gestor (usuário "admin"), criada só se não houver usuários. */
  ADMIN_PASSWORD: z.string().min(6).optional(),
  MIGRATIONS_DIR: z.string().default("drizzle"),
  WEB_DIST: z.string().default("../web/dist"),
});

export const env = schema.parse(process.env);

if (env.NODE_ENV === "production" && env.JWT_SECRET.startsWith("dev-")) {
  throw new Error("Defina JWT_SECRET em produção.");
}
