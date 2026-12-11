import path from "node:path";
import { drizzle as drizzlePg, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { env } from "../env";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

const migrationsFolder = path.resolve(env.MIGRATIONS_DIR);

/**
 * Produção (Railway): Postgres via DATABASE_URL.
 * Desenvolvimento sem DATABASE_URL: Postgres embutido (PGlite) salvo em .pglite/.
 */
async function connect(): Promise<DB> {
  if (env.DATABASE_URL) {
    const client = postgres(env.DATABASE_URL, { max: 10, onnotice: () => {} });
    const db = drizzlePg(client, { schema });
    await migratePg(db, { migrationsFolder });
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = new PGlite(path.resolve(".pglite"));
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  console.log("[db] usando PGlite local (.pglite/) — defina DATABASE_URL para usar Postgres");
  return db as unknown as DB;
}

export const db: DB = await connect();
export { schema };
