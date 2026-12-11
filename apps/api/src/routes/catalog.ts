import { and, asc, eq, ilike, or, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { db } from "../db";
import { addons, consoleTypes, customers, financeCategories, games, settings, stations, suppliers } from "../db/schema";
import { audit, authenticate, badRequest, notFound, parse, requireManager, zId, zMoney, zOptText } from "../http";
import { broadcast } from "../realtime";

type AnyTable = PgTable & { id: any; name: any; active: any };

/** CRUD simples: listar (todos logados), criar/editar (permissão configurável). */
function crud(
  app: FastifyInstance,
  opts: {
    path: string;
    table: AnyTable;
    body: z.ZodType<Record<string, unknown>>;
    order?: any;
    write?: preHandlerHookHandler;
    search?: (q: string) => SQL | undefined;
    validate?: (data: Record<string, unknown>) => void;
  },
) {
  const { path, table, body } = opts;
  const write = opts.write ?? requireManager;
  const entity = path.replace("/api/", "");

  app.get(path, { preHandler: authenticate }, async (req) => {
    const q = parse(z.object({ q: z.string().optional(), active: z.enum(["true", "false"]).optional() }), req.query);
    const filters: (SQL | undefined)[] = [];
    if (q.active) filters.push(eq(table.active, q.active === "true"));
    if (q.q && opts.search) filters.push(opts.search(q.q));
    return db
      .select()
      .from(table as any)
      .where(and(...filters))
      .orderBy(opts.order ?? asc(table.name));
  });

  app.get(`${path}/:id`, { preHandler: authenticate }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const [row] = await db
      .select()
      .from(table as any)
      .where(eq(table.id, id));
    if (!row) throw notFound();
    return row;
  });

  app.post(path, { preHandler: write }, async (req) => {
    const data = parse(body, req.body);
    opts.validate?.(data);
    const [row] = (await db
      .insert(table)
      .values(data as any)
      .returning()) as any[];
    await audit(req.user.id, `${entity}.create`, entity, row.id, data);
    broadcast("catalog:changed", { entity });
    return row;
  });

  app.put(`${path}/:id`, { preHandler: write }, async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const data = parse(body, req.body);
    opts.validate?.(data);
    const [row] = (await db
      .update(table)
      .set({ ...data, updatedAt: new Date() } as any)
      .where(eq(table.id, id))
      .returning()) as any[];
    if (!row) throw notFound();
    await audit(req.user.id, `${entity}.update`, entity, id, data);
    broadcast("catalog:changed", { entity });
    return row;
  });
}

export async function catalogRoutes(app: FastifyInstance) {
  const active = z.boolean().default(true);
  const name = z.string().trim().min(1).max(120);

  crud(app, {
    path: "/api/console-types",
    table: consoleTypes,
    body: z.object({ name, price30: zMoney, priceHour: zMoney, active }),
  });

  crud(app, {
    path: "/api/stations",
    table: stations,
    order: asc(stations.number),
    body: z.object({ number: z.number().int().min(1), name, consoleTypeId: zId, active }),
  });

  crud(app, {
    path: "/api/games",
    table: games,
    body: z.object({ name, consoleTypeId: zId.nullish().transform((v) => v ?? null), active }),
    search: (q) => ilike(games.name, `%${q}%`),
  });

  crud(app, {
    path: "/api/addons",
    table: addons,
    body: z.object({
      name,
      chargeType: z.enum(["fixed", "hourly"]),
      price: zMoney,
      proportionalDefault: z.boolean().default(false),
      active,
    }),
  });

  crud(app, {
    path: "/api/suppliers",
    table: suppliers,
    body: z.object({
      name,
      document: zOptText,
      phone: zOptText,
      email: zOptText,
      contact: zOptText,
      notes: zOptText,
      active,
    }),
    search: (q) => ilike(suppliers.name, `%${q}%`),
  });

  crud(app, {
    path: "/api/finance-categories",
    table: financeCategories,
    body: z.object({ name, type: z.enum(["expense", "income"]), active }),
  });

  // Clientes: atendente também cadastra.
  crud(app, {
    path: "/api/customers",
    table: customers,
    write: authenticate,
    body: z.object({
      name,
      nickname: zOptText,
      phone: zOptText,
      document: zOptText,
      birthDate: zOptText,
      notes: zOptText,
      isChild: z.boolean().default(false),
      guardianName: zOptText,
      guardianPhone: zOptText,
      guardianAddress: zOptText,
      active,
    }),
    validate: (c) => {
      if (c.isChild && (!c.guardianName || !c.guardianPhone || !c.guardianAddress)) {
        throw badRequest("Criança: preencha nome, telefone e endereço do responsável legal.");
      }
    },
    search: (q) =>
      or(ilike(customers.name, `%${q}%`), ilike(customers.nickname, `%${q}%`), ilike(customers.phone, `%${q}%`)),
  });

  // ── Configurações gerais ──
  app.get("/api/settings", { preHandler: authenticate }, async () => {
    const [row] = await db.select().from(settings).where(eq(settings.id, 1));
    return row;
  });

  app.put("/api/settings", { preHandler: requireManager }, async (req) => {
    const data = parse(
      z.object({
        businessName: name,
        toleranceMinutes: z.number().int().min(0).max(29),
        warnBeforeMinutes: z.number().int().min(0).max(30),
        extraAlertEveryMinutes: z.number().int().min(1).max(120),
      }),
      req.body,
    );
    const [row] = await db
      .update(settings)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(settings.id, 1))
      .returning();
    await audit(req.user.id, "settings.update", "settings", "1", data);
    broadcast("catalog:changed", { entity: "settings" });
    return row;
  });
}
