import postgres from "postgres";

/**
 * Conexão direta com o Postgres do Supabase, usada só no servidor.
 * `prepare: false` é obrigatório com o pooler em modo transação (Supabase/Vercel).
 */
export type Sql = postgres.Sql<Record<string, unknown>>;

const globalForDb = globalThis as unknown as { __symbSql?: Sql };

export function getSql(): Sql {
  if (!globalForDb.__symbSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL não está definida");
    globalForDb.__symbSql = postgres(url, {
      prepare: false,
      max: Number(process.env.DATABASE_POOL_SIZE ?? 5),
      idle_timeout: 20,
      onnotice: () => {},
    });
  }
  return globalForDb.__symbSql;
}

export async function closeSql(): Promise<void> {
  if (globalForDb.__symbSql) {
    await globalForDb.__symbSql.end({ timeout: 5 });
    globalForDb.__symbSql = undefined;
  }
}
