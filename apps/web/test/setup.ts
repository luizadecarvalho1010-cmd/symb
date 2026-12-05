/**
 * Os testes de integração rodam contra um Postgres LOCAL com as migrations aplicadas:
 * - Supabase local (`supabase start`) → padrão abaixo; ou
 * - `pnpm db:test:setup` (Postgres sem Docker) → exporte a URL que ele imprime.
 */
// Supabase (Storage) do .env.local, se houver; o banco de teste é definido abaixo.
try {
  process.loadEnvFile(new URL("../.env.local", import.meta.url).pathname);
} catch {
  // sem .env.local: testes de Storage são pulados
}

const url = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  throw new Error(`TEST_DATABASE_URL precisa apontar para um banco local (recebido: ${host}).`);
}
process.env.DATABASE_URL = url;
process.env.OWNER_EMAIL = "";
