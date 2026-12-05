import { getSql } from "./db";
import { forbidden, unauthorized } from "./errors";
import { hashToken, TOKEN_PREFIX } from "./tokens";

export interface AuthContext {
  userId: string;
  via: "token" | "session";
}

/**
 * Descobre quem está chamando:
 * 1. `Authorization: Bearer symb_...` → token pessoal (extensão, scripts);
 * 2. senão, a sessão do Supabase (cookies do navegador).
 */
export async function authenticate(request: Request, opts: { sessionOnly?: boolean } = {}): Promise<AuthContext> {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    if (opts.sessionOnly) throw forbidden("Esta ação só pode ser feita pelo app, com login.");
    const token = header.slice(7).trim();
    if (!token.startsWith(TOKEN_PREFIX)) throw unauthorized("Token inválido");
    return { userId: await userIdFromToken(token), via: "token" };
  }
  return { userId: await userIdFromSession(), via: "session" };
}

async function userIdFromToken(token: string): Promise<string> {
  const sql = getSql();
  const [row] = await sql<{ id: string; user_id: string; stale: boolean }[]>`
    select id, user_id, (last_used_at is null or last_used_at < now() - interval '1 minute') as stale
    from public.api_tokens
    where token_hash = ${hashToken(token)} and revoked_at is null
  `;
  if (!row) throw unauthorized("Token inválido ou revogado");
  if (row.stale) {
    // Não bloqueia a requisição por causa disso.
    sql`update public.api_tokens set last_used_at = now() where id = ${row.id}`.catch(() => {});
  }
  return row.user_id;
}

async function userIdFromSession(): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw unauthorized();

  // Import dinâmico: só existe dentro de uma requisição do Next.
  const [{ cookies }, { createServerClient }] = await Promise.all([
    import("next/headers"),
    import("@supabase/ssr"),
  ]);
  const cookieStore = await cookies();
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options);
        } catch {
          // Em Server Components os cookies são somente leitura; o refresh acontece no proxy.
        }
      },
    },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw unauthorized();
  assertOwner(data.user.email);
  return data.user.id;
}

export function assertOwner(email: string | undefined | null): void {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (owner && email?.toLowerCase() !== owner) throw forbidden("Este app é de uso pessoal.");
}
