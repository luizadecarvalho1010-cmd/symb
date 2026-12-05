import { badRequest } from "@/lib/errors";

/**
 * Cursor opaco para paginação por chave (created_at, id).
 * `ts` é o texto do timestamp vindo do Postgres, para não perder os microssegundos.
 * Na consulta ele precisa ser enviado como texto (`::text::timestamptz`): se o driver
 * souber que o parâmetro é timestamptz, converte para Date do JS e corta em milissegundos.
 */
const TS_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}(:?\d{2})?|Z)?$/;

export function encodeCursor(ts: string, id: string): string {
  return Buffer.from(`${ts}|${id}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): { ts: string; id: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("|");
  const ts = raw.slice(0, sep);
  const id = raw.slice(sep + 1);
  if (sep < 1 || !/^[0-9a-f-]{36}$/i.test(id) || !TS_RE.test(ts)) {
    throw badRequest("Cursor inválido");
  }
  return { ts, id };
}
