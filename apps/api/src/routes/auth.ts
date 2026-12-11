import bcrypt from "bcryptjs";
import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db";
import { users } from "../db/schema";
import { audit, authenticate, badRequest, conflict, notFound, parse, requireManager, zId } from "../http";

const publicUser = {
  id: users.id,
  name: users.name,
  username: users.username,
  role: users.role,
  active: users.active,
};

export async function authRoutes(app: FastifyInstance) {
  app.post("/api/auth/login", async (req) => {
    const body = parse(z.object({ username: z.string().trim().toLowerCase(), password: z.string() }), req.body);
    const [user] = await db.select().from(users).where(eq(users.username, body.username));
    if (!user || !user.active || !(await bcrypt.compare(body.password, user.passwordHash))) {
      throw badRequest("Usuário ou senha inválidos.");
    }
    const payload = { id: user.id, name: user.name, role: user.role };
    const token = app.jwt.sign(payload, { expiresIn: "30d" });
    return { token, user: payload };
  });

  app.get("/api/auth/me", { preHandler: authenticate }, async (req) => req.user);

  app.post("/api/auth/password", { preHandler: authenticate }, async (req) => {
    const body = parse(z.object({ current: z.string(), next: z.string().min(6) }), req.body);
    const [user] = await db.select().from(users).where(eq(users.id, req.user.id));
    if (!user || !(await bcrypt.compare(body.current, user.passwordHash))) throw badRequest("Senha atual incorreta.");
    await db
      .update(users)
      .set({ passwordHash: await bcrypt.hash(body.next, 10), updatedAt: new Date() })
      .where(eq(users.id, user.id));
    return { ok: true };
  });

  // ── Usuários (só gestor) ──
  const userBody = z.object({
    name: z.string().trim().min(1),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9._-]{3,}$/, "use letras, números, ponto ou traço (mín. 3)"),
    role: z.enum(["manager", "attendant"]),
    active: z.boolean().default(true),
    password: z.string().min(6, "mínimo 6 caracteres").nullish(),
  });

  app.get("/api/users", { preHandler: requireManager }, async () =>
    db.select(publicUser).from(users).orderBy(asc(users.name)),
  );

  app.post("/api/users", { preHandler: requireManager }, async (req) => {
    const body = parse(userBody, req.body);
    if (!body.password) throw badRequest("Defina uma senha.");
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, body.username));
    if (exists) throw conflict("Este usuário já existe.");
    const { password, ...rest } = body;
    const [row] = await db
      .insert(users)
      .values({ ...rest, passwordHash: await bcrypt.hash(password, 10) })
      .returning(publicUser);
    await audit(req.user.id, "user.create", "user", row.id, { username: row.username, role: row.role });
    return row;
  });

  app.put("/api/users/:id", { preHandler: requireManager }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const body = parse(userBody, req.body);
    if (id === req.user.id && (!body.active || body.role !== "manager")) {
      throw badRequest("Você não pode desativar ou rebaixar o próprio usuário.");
    }
    const { password, ...rest } = body;
    const [row] = await db
      .update(users)
      .set({ ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}), updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning(publicUser);
    if (!row) throw notFound();
    await audit(req.user.id, "user.update", "user", id, { ...rest, passwordChanged: !!password });
    return row;
  });
}
