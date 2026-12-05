import { getSql } from "@/lib/db";
import { json, route } from "@/lib/http";

/** A extensão usa para testar a conexão e o token. */
export const GET = route(async ({ auth }) => {
  const sql = getSql();
  const [user] = await sql<{ email: string | null }[]>`select email from auth.users where id = ${auth.userId}`;
  const [counted] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.items where user_id = ${auth.userId}
  `;
  return json({ userId: auth.userId, email: user?.email ?? null, via: auth.via, itemCount: counted?.count ?? 0 });
});
