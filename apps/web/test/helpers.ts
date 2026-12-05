import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { createToken } from "@/server/tokens";

/** Cria um usuário descartável (apagado no fim, com tudo o que for dele, via cascade). */
export async function createTestUser() {
  const sql = getSql();
  const id = randomUUID();
  await sql`insert into auth.users (id, email) values (${id}, ${`test-${id}@symb.test`})`;
  const { token } = await createToken(sql, id, "teste");
  return {
    id,
    token,
    cleanup: async () => {
      await sql`delete from auth.users where id = ${id}`;
    },
  };
}

/** Monta um Request como o Next entregaria a um Route Handler. */
export function req(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Request {
  const headers = new Headers();
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`http://localhost${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

export const ctx = <P extends Record<string, string | string[]>>(params: P) => ({ params: Promise.resolve(params) });
