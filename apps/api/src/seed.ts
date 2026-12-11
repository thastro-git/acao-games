import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { addons, consoleTypes, financeCategories, settings, stations, users } from "./db/schema";
import { env } from "./env";

/** Dados iniciais, criados só quando o banco está vazio. */
export async function seed() {
  await db.insert(settings).values({ id: 1 }).onConflictDoNothing();

  const [{ count: userCount }] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
  if (userCount === 0) {
    const password = env.ADMIN_PASSWORD ?? (env.NODE_ENV === "production" ? null : "admin123");
    if (!password) throw new Error("Defina ADMIN_PASSWORD para criar o primeiro gestor.");
    await db.insert(users).values({
      name: "Administrador",
      username: "admin",
      passwordHash: await bcrypt.hash(password, 10),
      role: "manager",
    });
    console.log('[seed] usuário gestor criado: "admin" (senha = ADMIN_PASSWORD)');
  }

  const [{ count: typeCount }] = await db.select({ count: sql<number>`count(*)::int` }).from(consoleTypes);
  if (typeCount === 0) {
    const [ps5, ps4] = await db
      .insert(consoleTypes)
      .values([{ name: "PS5" }, { name: "PS4" }])
      .returning();
    // 16 TVs: 1–8 PS5 e 9–16 PS4 (ajustável em Cadastros > TVs).
    await db.insert(stations).values(
      Array.from({ length: 16 }, (_, i) => ({
        number: i + 1,
        name: `TV ${String(i + 1).padStart(2, "0")}`,
        consoleTypeId: i < 8 ? ps5.id : ps4.id,
      })),
    );
    await db.insert(addons).values([
      { name: "Controle extra", chargeType: "hourly" },
      { name: "Headset", chargeType: "hourly" },
    ]);
    console.log("[seed] PS5/PS4, 16 TVs e adicionais criados (preços zerados: configure no painel)");
  }

  const [{ count: catCount }] = await db.select({ count: sql<number>`count(*)::int` }).from(financeCategories);
  if (catCount === 0) {
    const expense = [
      "Mercadorias",
      "Aluguel",
      "Energia elétrica",
      "Água",
      "Internet e telefone",
      "Salários e pró-labore",
      "Manutenção e equipamentos",
      "Jogos e assinaturas",
      "Impostos e taxas",
      "Marketing",
      "Outras despesas",
    ];
    const income = ["Eventos e festas", "Outras receitas"];
    await db.insert(financeCategories).values([
      ...expense.map((name) => ({ name, type: "expense" as const })),
      ...income.map((name) => ({ name, type: "income" as const })),
    ]);
    console.log("[seed] categorias financeiras criadas");
  }
}
