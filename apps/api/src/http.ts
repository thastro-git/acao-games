import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "./db";
import { auditLog } from "./db/schema";
import type { Tx } from "./db";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string) => new HttpError(400, msg);
export const notFound = (msg = "Não encontrado") => new HttpError(404, msg);
export const conflict = (msg: string) => new HttpError(409, msg);

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.join(".");
    throw badRequest(field ? `${field}: ${issue.message}` : (issue?.message ?? "Dados inválidos"));
  }
  return result.data;
}

export interface AuthUser {
  id: string;
  name: string;
  role: "manager" | "attendant";
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

export async function authenticate(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return reply.code(401).send({ error: "Sessão expirada, entre novamente." });
  }
}

export async function requireManager(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, reply);
  if (reply.sent) return;
  if (req.user.role !== "manager") return reply.code(403).send({ error: "Apenas o gestor pode fazer isso." });
}

export async function audit(
  userId: string | null,
  action: string,
  entity: string,
  entityId: string | null,
  data?: unknown,
  tx: Tx | typeof db = db,
) {
  await tx.insert(auditLog).values({ userId, action, entity, entityId, data: data ?? null });
}

// Validadores comuns
export const zMoney = z.number().int().min(0).max(100_000_00);
export const zId = z.string().uuid();
export const zOptText = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((v) => (v ? v : null));
