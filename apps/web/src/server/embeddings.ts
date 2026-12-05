import {
  EMBEDDING_DIMS,
  EMBEDDING_PROVIDERS,
  embeddingText,
  type EmbeddingProvider,
  type EmbeddingStatus,
  type EmbeddingsSave,
  type ItemSummary,
  type PendingEmbedding,
  type SearchHit,
  type SearchPage,
} from "@symb/shared";
import type { Sql } from "@/lib/db";
import { badRequest, conflict, HttpError, notFound } from "@/lib/errors";
import { summaryColumns, toSummary } from "./items";

/**
 * Ideias relacionadas e busca por sentido (pgvector, distância de cosseno).
 * Com o provedor local, quem calcula os vetores é o navegador: o servidor entrega a fila
 * (GET /api/embeddings/pending) e guarda o resultado (POST /api/embeddings).
 * Com a OpenAI, o próprio servidor calcula (job agendado e consultas).
 */

type Row = Record<string, unknown>;

export function embeddingConfig() {
  const provider: EmbeddingProvider = process.env.EMBEDDINGS_PROVIDER === "openai" ? "openai" : "local";
  const base = EMBEDDING_PROVIDERS[provider];
  const min = Number(process.env.EMBEDDINGS_RELATED_MIN);
  return { provider, ...base, relatedMin: Number.isFinite(min) && process.env.EMBEDDINGS_RELATED_MIN ? min : base.relatedMin };
}

/** pgvector recebe o vetor como texto: "[0.1,0.2,...]". */
export const toVector = (v: number[]) => `[${v.join(",")}]`;
export const fromVector = (v: unknown): number[] | null => (typeof v === "string" ? (JSON.parse(v) as number[]) : null);

// ---------------------------------------------------------------------------
// Fila
// ---------------------------------------------------------------------------

/** Precisa de vetor: marcado como pendente, ou indexado com outro modelo (trocou de provedor). */
const needsEmbedding = (sql: Sql, model: string) =>
  sql`(i.embedding_status = 'pending' or i.embedding_model is distinct from ${model})`;

export async function embeddingStatus(sql: Sql, userId: string): Promise<EmbeddingStatus> {
  const cfg = embeddingConfig();
  const [c] = await sql<{ total: number; done: number; pending: number; error: number }[]>`
    select count(*)::int as total,
      count(*) filter (where not ${needsEmbedding(sql, cfg.model)} and i.embedding_status = 'done')::int as done,
      count(*) filter (where ${needsEmbedding(sql, cfg.model)})::int as pending,
      count(*) filter (where not ${needsEmbedding(sql, cfg.model)} and i.embedding_status = 'error')::int as error
    from public.items i where i.user_id = ${userId}
  `;
  return {
    provider: cfg.provider,
    model: cfg.model,
    runsIn: cfg.runsIn,
    hubModel: cfg.provider === "local" ? EMBEDDING_PROVIDERS.local.hubModel : null,
    modelHost: cfg.provider === "local" ? process.env.EMBEDDINGS_MODEL_HOST || null : null,
    counts: c ?? { total: 0, done: 0, pending: 0, error: 0 },
  };
}

/** Próximos itens a indexar, com o texto que os representa. Itens sem texto saem da fila. */
export async function pendingEmbeddings(sql: Sql, userId: string, limit: number): Promise<PendingEmbedding[]> {
  const { model } = embeddingConfig();
  for (;;) {
    const rows = await sql<Row[]>`
      select i.id, i.type, i.title, i.description, i.site_name, i.highlight_text, i.image_alt, i.note,
             left(i.content_text, 4000) as content_text, i.updated_at::text as updated_at_text
      from public.items i
      where i.user_id = ${userId} and ${needsEmbedding(sql, model)}
      order by i.created_at desc, i.id desc
      limit ${limit}
    `;
    const out: PendingEmbedding[] = [];
    const empty: string[] = [];
    for (const r of rows) {
      const text = embeddingText({
        type: String(r.type),
        title: r.title as string | null,
        description: r.description as string | null,
        highlightText: r.highlight_text as string | null,
        imageAlt: r.image_alt as string | null,
        note: r.note as string | null,
        contentText: r.content_text as string | null,
      });
      if (text) out.push({ id: String(r.id), updatedAt: String(r.updated_at_text), text });
      else empty.push(String(r.id));
    }
    if (empty.length) {
      await sql`
        update public.items set embedding = null, embedding_model = ${model}, embedding_status = 'error',
          embedding_error = 'Sem texto para indexar'
        where user_id = ${userId} and id = any(${empty}::uuid[])`;
    }
    // Se a página inteira era de itens sem texto, busca a próxima.
    if (out.length || rows.length < limit) return out;
  }
}

export async function saveEmbeddings(sql: Sql, userId: string, input: EmbeddingsSave) {
  const { model } = embeddingConfig();
  if (input.model !== model) throw conflict(`O servidor agora usa o modelo ${model}; recarregue a página`);
  let saved = 0;
  let stale = 0;
  await sql.begin(async (tx) => {
    for (const item of input.items) {
      const result = item.embedding
        ? await tx`
            update public.items
            set embedding = ${toVector(item.embedding)}::extensions.vector, embedding_model = ${model},
                embedding_status = 'done', embedding_error = null, embedded_at = now()
            where id = ${item.id} and user_id = ${userId} and updated_at::text = ${item.updatedAt}`
        : await tx`
            update public.items
            set embedding_model = ${model}, embedding_status = 'error',
                embedding_error = ${item.error ?? "Falha ao calcular"}
            where id = ${item.id} and user_id = ${userId} and updated_at::text = ${item.updatedAt}`;
      // Mudou desde que o texto foi lido: continua pendente e volta na próxima rodada.
      if (result.count) saved++;
      else stale++;
    }
  });
  return { saved, stale };
}

/** "Indexar de novo": tudo volta para a fila. */
export async function resetEmbeddings(sql: Sql, userId: string) {
  const result = await sql`
    update public.items set embedding_status = 'pending', embedding_error = null where user_id = ${userId}`;
  return { pending: result.count };
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

/**
 * Itens de ideia parecida, vindos de outras fontes: ficam de fora o próprio item, a página
 * de onde um destaque veio, os destaques da própria página e outros itens do mesmo endereço.
 */
export async function relatedItems(
  sql: Sql,
  userId: string,
  itemId: string,
  limit: number,
  /** similaridade mínima; padrão: a do provedor. O shuffle passa -1 (sem piso: quer variedade, não precisão). */
  minSimilarity: number = embeddingConfig().relatedMin,
): Promise<{ status: "ready" | "pending" | "unavailable"; items: (ItemSummary & { similarity: number })[] }> {
  const [src] = await sql<Row[]>`
    select id, parent_id, url_normalized, embedding::text as embedding, embedding_model, embedding_status
    from public.items where id = ${itemId} and user_id = ${userId}`;
  if (!src) throw notFound();
  if (!src.embedding) return { status: src.embedding_status === "error" ? "unavailable" : "pending", items: [] };

  const rows = await sql<Row[]>`
    select ${summaryColumns(sql)}, 1 - (i.embedding <=> ${src.embedding as string}::extensions.vector) as similarity
    from public.items i
    where i.user_id = ${userId}
      and i.embedding is not null
      and i.embedding_model = ${src.embedding_model as string}
      and i.id <> ${itemId}
      and i.id is distinct from ${(src.parent_id as string | null) ?? null}::uuid
      and i.parent_id is distinct from ${itemId}::uuid
      and 1 - (i.embedding <=> ${src.embedding as string}::extensions.vector) >= ${minSimilarity}::real
      ${src.url_normalized ? sql`and i.url_normalized is distinct from ${src.url_normalized as string}` : sql``}
    order by i.embedding <=> ${src.embedding as string}::extensions.vector
    limit ${limit}
  `;
  return { status: "ready", items: rows.map((r) => ({ ...toSummary(r), similarity: Number(r.similarity) })) };
}

/** Busca por sentido; vai até MAX_SEMANTIC resultados (depois disso, já não é "parecido"). */
const MAX_SEMANTIC = 90;

export async function semanticSearch(
  sql: Sql,
  userId: string,
  q: { embedding: number[]; type?: string; tag?: string; collection?: string; limit: number; cursor?: string },
): Promise<SearchPage> {
  const offset = q.cursor ? Number(Buffer.from(q.cursor, "base64url").toString("utf8").replace(/^s:/, "")) : 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_SEMANTIC) throw badRequest("Cursor inválido");
  const { model } = embeddingConfig();
  const vec = toVector(q.embedding);
  const limit = Math.min(q.limit, MAX_SEMANTIC - offset);
  const rows = await sql<Row[]>`
    select ${summaryColumns(sql)}, 1 - (i.embedding <=> ${vec}::extensions.vector) as similarity
    from public.items i
    where i.user_id = ${userId} and i.embedding is not null and i.embedding_model = ${model}
      ${q.type ? sql`and i.type = ${q.type}` : sql``}
      ${q.collection
        ? sql`and exists (select 1 from public.item_collections ic where ic.item_id = i.id and ic.collection_id = ${q.collection})`
        : sql``}
      ${q.tag ? sql`and exists (select 1 from public.item_tags it where it.item_id = i.id and it.tag_id = ${q.tag})` : sql``}
    order by i.embedding <=> ${vec}::extensions.vector, i.id
    limit ${limit + 1} offset ${offset}
  `;
  const hasMore = rows.length > limit && offset + limit < MAX_SEMANTIC;
  const page = rows.slice(0, limit);
  return {
    items: page.map((r): SearchHit => ({ ...toSummary(r), snippet: null })),
    nextCursor: hasMore ? Buffer.from(`s:${offset + limit}`, "utf8").toString("base64url") : null,
    total: null,
    approximate: false,
    terms: [],
  };
}

/** "Shuffle a partir daqui": uma amostra ao acaso entre os 30 mais próximos. */
export async function shuffleFrom(sql: Sql, userId: string, itemId: string, n: number) {
  const { status, items } = await relatedItems(sql, userId, itemId, 30, -1);
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return { status, items: pool.slice(0, n) };
}

// ---------------------------------------------------------------------------
// Provedor OpenAI (opcional, no servidor)
// ---------------------------------------------------------------------------

export async function openaiEmbed(texts: string[]): Promise<number[][]> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new HttpError(503, "embeddings_unavailable", "OPENAI_API_KEY não configurada");
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: EMBEDDING_PROVIDERS.openai.apiModel, input: texts, dimensions: EMBEDDING_DIMS }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new HttpError(502, "embeddings_failed", `OpenAI respondeu ${res.status}: ${body?.error?.message ?? ""}`.trim());
  }
  const data = (await res.json()) as { data: { index: number; embedding: number[] }[] };
  return data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

/** Job do provedor OpenAI: indexa o que está pendente, em lotes. */
export async function processPendingOnServer(sql: Sql, opts: { userId?: string; maxItems?: number } = {}) {
  const cfg = embeddingConfig();
  if (cfg.provider !== "openai") return { processed: 0, skipped: "o provedor local roda no navegador" };
  const users = opts.userId
    ? [opts.userId]
    : (await sql<{ user_id: string }[]>`select distinct user_id from public.items where embedding_status = 'pending' or embedding_model is distinct from ${cfg.model}`).map(
        (u) => u.user_id,
      );
  let processed = 0;
  const max = opts.maxItems ?? 500;
  for (const userId of users) {
    while (processed < max) {
      const batch = await pendingEmbeddings(sql, userId, Math.min(64, max - processed));
      if (!batch.length) break;
      const vectors = await openaiEmbed(batch.map((b) => b.text));
      await saveEmbeddings(sql, userId, {
        model: cfg.model,
        items: batch.map((b, i) => ({ id: b.id, updatedAt: b.updatedAt, embedding: vectors[i]! })),
      });
      processed += batch.length;
    }
  }
  return { processed };
}
