import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Sql } from "@/lib/db";

/**
 * Cópias das imagens no Supabase Storage (bucket privado "media"), para que nada suma
 * quando o site original cair ou mudar. Caminho: <user_id>/<sha256>.<ext>.
 */

export const BUCKET = "media";
const MAX_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;

const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
};

export class MediaError extends Error {}

let client: SupabaseClient | null | undefined;

/** Cliente com a chave de serviço (só no servidor). null se o Storage não estiver configurado. */
export function storageClient(): SupabaseClient | null {
  if (client === undefined) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    client = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  }
  return client;
}

/** URL pela qual o app serve uma imagem guardada. */
export const mediaUrl = (path: string) => `/api/media/${path}`;

// ---------------------------------------------------------------------------
// Baixar
// ---------------------------------------------------------------------------

/** Reconhece o formato pelos primeiros bytes (alguns CDNs mandam application/octet-stream). */
export function sniffImageType(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /avi[fs]/.test(ascii(8, 12))) return "image/avif";
  const head = new TextDecoder().decode(b.subarray(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

function isPrivateAddress(ip: string): boolean {
  if (ip === "::1" || ip === "::" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const parts = v4.split(".").map(Number);
  if (parts.length !== 4) return false;
  const [a, b] = parts as [number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/**
 * Em produção, o servidor não busca endereços internos (rede privada, localhost, metadados da nuvem):
 * evita que alguém com um token use o app para sondar a rede.
 */
async function assertPublicHost(url: URL) {
  if (process.env.NODE_ENV !== "production" || process.env.MEDIA_ALLOW_PRIVATE_HOSTS === "1") return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.some(isPrivateAddress)) throw new MediaError("Endereço de imagem não permitido");
}

export async function fetchRemoteImage(
  rawUrl: string,
  referer?: string | null,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const url = new URL(rawUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new MediaError("URL de imagem inválida");
  await assertPublicHost(url);

  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        // Alguns CDNs recusam clientes que não parecem navegador ou que não vêm da página.
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        accept: "image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8",
        ...(referer ? { referer } : {}),
      },
    });
  } catch (err) {
    throw new MediaError(`Não foi possível baixar a imagem (${(err as Error).name})`);
  }
  if (!res.ok || !res.body) throw new MediaError(`O site respondeu ${res.status} ao baixar a imagem`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) throw new MediaError("Imagem grande demais (máx. 20 MB)");

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new MediaError("Imagem grande demais (máx. 20 MB)");
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  const header = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  const contentType = TYPES[header] ? header : sniffImageType(bytes);
  if (!contentType) throw new MediaError("O endereço não é uma imagem");
  return { bytes, contentType };
}

export function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; contentType: string } {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/is.exec(dataUrl.trim());
  if (!match) throw new MediaError("Imagem embutida inválida");
  const bytes = Buffer.from(match[2]!.replace(/\s+/g, ""), "base64");
  const contentType = sniffImageType(bytes) ?? match[1]!.toLowerCase();
  if (!TYPES[contentType]) throw new MediaError("Formato de imagem não suportado");
  if (bytes.byteLength > MAX_BYTES) throw new MediaError("Imagem grande demais (máx. 20 MB)");
  return { bytes, contentType };
}

// ---------------------------------------------------------------------------
// Guardar, ler, apagar
// ---------------------------------------------------------------------------

export async function storeImage(userId: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const storage = storageClient();
  if (!storage) throw new MediaError("Storage não configurado (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `${userId}/${hash}.${TYPES[contentType] ?? "bin"}`;
  const { error } = await storage.storage.from(BUCKET).upload(path, bytes, {
    contentType,
    upsert: true,
    cacheControl: "31536000",
  });
  if (error) throw new MediaError(`Falha ao gravar no Storage: ${error.message}`);
  return path;
}

export async function readImage(path: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const storage = storageClient();
  if (!storage) return null;
  const { data, error } = await storage.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  const ext = path.split(".").pop() ?? "";
  const contentType = Object.entries(TYPES).find(([, e]) => e === ext)?.[0] ?? data.type ?? "application/octet-stream";
  return { bytes: await data.arrayBuffer(), contentType };
}

/** Apaga arquivos que nenhum item usa mais (a mesma imagem pode estar em vários itens). */
export async function removeUnreferenced(sql: Sql, userId: string, paths: (string | null | undefined)[]) {
  const storage = storageClient();
  const candidates = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  if (!storage || !candidates.length) return;
  const used = await sql<{ path: string }[]>`
    select image_path as path from public.items where user_id = ${userId} and image_path = any(${candidates}::text[])
    union
    select cover_image_path from public.items where user_id = ${userId} and cover_image_path = any(${candidates}::text[])
  `;
  const usedSet = new Set(used.map((u) => u.path));
  const orphans = candidates.filter((p) => !usedSet.has(p));
  if (orphans.length) await storage.storage.from(BUCKET).remove(orphans);
}

// ---------------------------------------------------------------------------
// Copiar as imagens de um item (roda depois da resposta, sem atrasar o salvamento)
// ---------------------------------------------------------------------------

export async function copyItemMedia(sql: Sql, userId: string, itemId: string): Promise<void> {
  if (!storageClient()) return;
  const [item] = await sql<
    { url: string | null; image_url: string | null; image_path: string | null; cover_image_url: string | null; cover_image_path: string | null; attempts: number }[]
  >`
    select url, image_url, image_path, cover_image_url, cover_image_path,
           coalesce((metadata->>'mediaAttempts')::int, 0) as attempts
    from public.items where id = ${itemId} and user_id = ${userId}
  `;
  if (!item || item.attempts >= MAX_ATTEMPTS) return;

  const jobs: { column: "image_path" | "cover_image_path"; url: string }[] = [];
  if (item.image_url && !item.image_path) jobs.push({ column: "image_path", url: item.image_url });
  if (item.cover_image_url && !item.cover_image_path) jobs.push({ column: "cover_image_path", url: item.cover_image_url });
  if (!jobs.length) return;

  const errors: string[] = [];
  for (const job of jobs) {
    try {
      const { bytes, contentType } = await fetchRemoteImage(job.url, item.url);
      const path = await storeImage(userId, bytes, contentType);
      await sql`update public.items set ${sql({ [job.column]: path })} where id = ${itemId} and user_id = ${userId}`;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  await sql`
    update public.items
    set metadata = case when ${errors.length > 0}
      then metadata || jsonb_build_object('mediaError', ${errors.join("; ")}::text,
                                          'mediaAttempts', coalesce((metadata->>'mediaAttempts')::int, 0) + 1)
      else metadata - 'mediaError' - 'mediaAttempts' end
    where id = ${itemId} and user_id = ${userId}
  `;
}

/** Copia o que ficou pendente (falhas anteriores, itens antigos). Usado pelo job agendado. */
export async function copyPendingMedia(sql: Sql, opts: { userId?: string; limit?: number } = {}) {
  const rows = await sql<{ id: string; user_id: string }[]>`
    select id, user_id from public.items
    where ((image_url is not null and image_path is null) or (cover_image_url is not null and cover_image_path is null))
      and coalesce((metadata->>'mediaAttempts')::int, 0) < ${MAX_ATTEMPTS}
      ${opts.userId ? sql`and user_id = ${opts.userId}` : sql``}
    order by created_at desc
    limit ${opts.limit ?? 50}
  `;
  for (const r of rows) await copyItemMedia(sql, r.user_id, r.id);
  return { processed: rows.length };
}
