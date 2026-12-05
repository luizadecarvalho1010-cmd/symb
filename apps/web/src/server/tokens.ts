import type { ApiToken } from "@symb/shared";
import type { Sql } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { displayPrefix, generateToken, hashToken } from "@/lib/tokens";

type Row = { id: string; name: string; token_prefix: string; last_used_at: Date | null; revoked_at: Date | null; created_at: Date };

const toToken = (r: Row): ApiToken => ({
  id: r.id,
  name: r.name,
  tokenPrefix: r.token_prefix,
  lastUsedAt: r.last_used_at?.toISOString() ?? null,
  revokedAt: r.revoked_at?.toISOString() ?? null,
  createdAt: r.created_at.toISOString(),
});

/** Cria um token. O valor em texto só é devolvido aqui, uma única vez. */
export async function createToken(sql: Sql, userId: string, name: string): Promise<{ token: string; apiToken: ApiToken }> {
  const token = generateToken();
  const [row] = await sql<Row[]>`
    insert into public.api_tokens (user_id, name, token_prefix, token_hash)
    values (${userId}, ${name}, ${displayPrefix(token)}, ${hashToken(token)})
    returning id, name, token_prefix, last_used_at, revoked_at, created_at
  `;
  return { token, apiToken: toToken(row!) };
}

export async function listTokens(sql: Sql, userId: string): Promise<ApiToken[]> {
  const rows = await sql<Row[]>`
    select id, name, token_prefix, last_used_at, revoked_at, created_at
    from public.api_tokens where user_id = ${userId}
    order by revoked_at nulls first, created_at desc
  `;
  return rows.map(toToken);
}

export async function revokeToken(sql: Sql, userId: string, id: string): Promise<void> {
  const rows = await sql`
    update public.api_tokens set revoked_at = coalesce(revoked_at, now())
    where id = ${id} and user_id = ${userId} returning id
  `;
  if (!rows.length) throw notFound("Token");
}
