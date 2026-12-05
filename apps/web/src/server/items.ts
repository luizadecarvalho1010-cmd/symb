import {
  normalizeUrl,
  type CreateItemResult,
  type Item,
  type ItemCreate,
  type ItemListQuery,
  type ItemSummary,
  type ItemUpdate,
  type Page,
} from "@symb/shared";
import type { Sql } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { sanitizeArticle } from "@/lib/sanitize";
import { decodeCursor, encodeCursor } from "./cursor";
import { decodeDataUrl, MediaError, removeUnreferenced, storeImage } from "./media";

type Tx = Sql; // postgres.TransactionSql tem a mesma interface de consulta

const EXCERPT_CHARS = 280;

/** Colunas do resumo (cards do grid). `i` é o alias da tabela items. */
export function summaryColumns(sql: Sql) {
  return sql`
    i.id, i.type, i.url, i.title, i.description, i.site_name, i.author, i.published_at,
    i.cover_image_url, i.cover_image_path, i.image_url, i.image_path, i.image_alt,
    i.highlight_text, i.note, i.parent_id, i.created_at, i.updated_at,
    left(coalesce(nullif(i.description, ''), i.content_text), ${EXCERPT_CHARS}) as excerpt,
    i.created_at::text as cursor_ts,
    coalesce((
      select json_agg(json_build_object('id', t.id, 'name', t.name) order by lower(t.name))
      from public.item_tags it join public.tags t on t.id = it.tag_id
      where it.item_id = i.id
    ), '[]'::json) as tags,
    coalesce((
      select json_agg(json_build_object('id', c.id, 'name', c.name) order by lower(c.name))
      from public.item_collections ic join public.collections c on c.id = ic.collection_id
      where ic.item_id = i.id
    ), '[]'::json) as collections
  `;
}

type Row = Record<string, unknown>;

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string | Date).toISOString());
const str = (v: unknown): string | null => (v == null ? null : String(v));

export function toSummary(r: Row): ItemSummary {
  return {
    id: String(r.id),
    type: r.type as ItemSummary["type"],
    url: str(r.url),
    title: str(r.title),
    description: str(r.description),
    siteName: str(r.site_name),
    author: str(r.author),
    publishedAt: iso(r.published_at),
    coverImageUrl: str(r.cover_image_url),
    coverImagePath: str(r.cover_image_path),
    imageUrl: str(r.image_url),
    imagePath: str(r.image_path),
    imageAlt: str(r.image_alt),
    highlightText: str(r.highlight_text),
    note: str(r.note),
    excerpt: str(r.excerpt),
    parentId: str(r.parent_id),
    tags: (r.tags as ItemSummary["tags"]) ?? [],
    collections: (r.collections as ItemSummary["collections"]) ?? [],
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

export async function getItem(sql: Sql, userId: string, id: string): Promise<Item> {
  const [row] = await sql<Row[]>`
    select ${summaryColumns(sql)},
      i.content_html, i.content_text, i.highlight_context, i.metadata, i.embedding_status
    from public.items i
    where i.id = ${id} and i.user_id = ${userId}
  `;
  if (!row) throw notFound();

  const [parentRows, childRows] = await Promise.all([
    row.parent_id
      ? sql<Row[]>`select ${summaryColumns(sql)} from public.items i
                   where i.id = ${row.parent_id as string} and i.user_id = ${userId}`
      : Promise.resolve([] as Row[]),
    sql<Row[]>`select ${summaryColumns(sql)} from public.items i
               where i.parent_id = ${id} and i.user_id = ${userId}
               order by i.created_at asc, i.id asc`,
  ]);

  return {
    ...toSummary(row),
    contentHtml: str(row.content_html),
    contentText: str(row.content_text),
    highlightContext: str(row.highlight_context),
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    embeddingStatus: row.embedding_status as Item["embeddingStatus"],
    parent: parentRows[0] ? toSummary(parentRows[0]) : null,
    children: childRows.map(toSummary),
  };
}

export async function listItems(sql: Sql, userId: string, q: ItemListQuery): Promise<Page<ItemSummary>> {
  const cursor = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await sql<Row[]>`
    select ${summaryColumns(sql)}
    from public.items i
    where i.user_id = ${userId}
      ${q.type ? sql`and i.type = ${q.type}` : sql``}
      ${q.collection
        ? sql`and exists (select 1 from public.item_collections ic
                          where ic.item_id = i.id and ic.collection_id = ${q.collection})`
        : sql``}
      ${q.tag
        ? sql`and exists (select 1 from public.item_tags it where it.item_id = i.id and it.tag_id = ${q.tag})`
        : sql``}
      ${cursor ? sql`and (i.created_at, i.id) < (${cursor.ts}::text::timestamptz, ${cursor.id}::uuid)` : sql``}
    order by i.created_at desc, i.id desc
    limit ${q.limit + 1}
  `;
  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;
  const last = page[page.length - 1];
  return {
    items: page.map(toSummary),
    nextCursor: hasMore && last ? encodeCursor(String(last.cursor_ts), String(last.id)) : null,
  };
}

/** Itens aleatórios para o modo shuffle. `order by random()` é rápido o bastante até centenas de milhares de itens. */
export async function randomItems(
  sql: Sql,
  userId: string,
  q: { n: number; type?: string; collection?: string; tag?: string },
): Promise<ItemSummary[]> {
  const rows = await sql<Row[]>`
    select ${summaryColumns(sql)}
    from public.items i
    where i.user_id = ${userId}
      ${q.type ? sql`and i.type = ${q.type}` : sql``}
      ${q.collection
        ? sql`and exists (select 1 from public.item_collections ic
                          where ic.item_id = i.id and ic.collection_id = ${q.collection})`
        : sql``}
      ${q.tag
        ? sql`and exists (select 1 from public.item_tags it where it.item_id = i.id and it.tag_id = ${q.tag})`
        : sql``}
    order by random()
    limit ${q.n}
  `;
  return rows.map(toSummary);
}

/** A extensão pergunta "esta página já está salva?". */
export async function lookupByUrl(
  sql: Sql,
  userId: string,
  url: string,
): Promise<{ item: ItemSummary | null; highlightCount: number }> {
  const normalized = normalizeUrl(url);
  const [row] = await sql<Row[]>`
    select ${summaryColumns(sql)},
      (select count(*)::int from public.items h
       where h.user_id = ${userId} and h.type = 'highlight' and h.url_normalized = ${normalized}) as highlight_count
    from public.items i
    where i.user_id = ${userId} and i.type = 'link' and i.url_normalized = ${normalized}
  `;
  if (row) return { item: toSummary(row), highlightCount: Number(row.highlight_count) };
  const [counted] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.items
    where user_id = ${userId} and type = 'highlight' and url_normalized = ${normalized}
  `;
  return { item: null, highlightCount: counted?.count ?? 0 };
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

export async function createItem(sql: Sql, userId: string, input: ItemCreate): Promise<CreateItemResult> {
  // Imagem embutida (data:...): grava no Storage antes, fora da transação.
  let embeddedImagePath: string | null = null;
  if (input.type === "image" && input.imageData) {
    try {
      const { bytes, contentType } = decodeDataUrl(input.imageData);
      embeddedImagePath = await storeImage(userId, bytes, contentType);
    } catch (err) {
      if (err instanceof MediaError) throw badRequest(err.message);
      throw err;
    }
  }

  const { id, deduped } = await sql.begin(async (txRaw) => {
    const tx = txRaw as unknown as Tx;
    let result: { id: string; deduped: boolean };

    switch (input.type) {
      case "link":
        result = await upsertLink(tx, userId, input);
        break;

      case "highlight": {
        const parent = await upsertLink(tx, userId, {
          url: input.url,
          title: input.pageTitle,
          siteName: input.siteName,
          author: input.author,
        });
        const [row] = await tx<{ id: string }[]>`
          insert into public.items (user_id, type, url, url_normalized, title, site_name, author,
                                    highlight_text, highlight_context, note, parent_id, metadata)
          values (${userId}, 'highlight', ${input.url ?? null}, ${normalizeUrl(input.url)}, ${input.pageTitle ?? null},
                  ${input.siteName ?? null}, ${input.author ?? null}, ${input.text ?? null}, ${input.context ?? null}, ${input.note ?? null},
                  ${parent.id}, ${tx.json((input.metadata ?? {}) as never)})
          returning id
        `;
        result = { id: row!.id, deduped: false };
        break;
      }

      case "image": {
        const normalizedPage = input.pageUrl ? normalizeUrl(input.pageUrl) : null;
        const [parent] = normalizedPage
          ? await tx<{ id: string }[]>`
              select id from public.items
              where user_id = ${userId} and type = 'link' and url_normalized = ${normalizedPage}`
          : [];
        const [row] = await tx<{ id: string }[]>`
          insert into public.items (user_id, type, url, url_normalized, title, site_name,
                                    image_url, image_path, image_alt, note, parent_id, metadata)
          values (${userId}, 'image', ${input.pageUrl ?? null}, ${normalizedPage}, ${input.pageTitle ?? null},
                  ${input.siteName ?? null}, ${input.imageUrl ?? null}, ${embeddedImagePath},
                  ${input.alt ?? null}, ${input.note ?? null}, ${parent?.id ?? null},
                  ${tx.json((input.metadata ?? {}) as never)})
          returning id
        `;
        result = { id: row!.id, deduped: false };
        break;
      }

      case "note": {
        const [row] = await tx<{ id: string }[]>`
          insert into public.items (user_id, type, title, url, url_normalized, note, metadata)
          values (${userId}, 'note', ${input.title ?? null}, ${input.url ?? null},
                  ${input.url ? normalizeUrl(input.url) : null}, ${input.note ?? null},
                  ${tx.json((input.metadata ?? {}) as never)})
          returning id
        `;
        result = { id: row!.id, deduped: false };
        break;
      }
    }

    if (input.tags?.length) await addTags(tx, userId, result.id, input.tags);
    if (input.collectionIds?.length) await addCollections(tx, userId, result.id, input.collectionIds);
    return result;
  });

  return { item: await getItem(sql, userId, id), deduped };
}

interface LinkFields {
  url: string;
  title?: string | null;
  description?: string | null;
  siteName?: string | null;
  author?: string | null;
  publishedAt?: string | null;
  coverImageUrl?: string | null;
  contentHtml?: string | null;
  contentText?: string | null;
  note?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Cria o link ou, se a URL já estiver salva, atualiza o existente:
 * campos novos preenchem/atualizam; campos ausentes mantêm o que já havia.
 */
async function upsertLink(tx: Tx, userId: string, f: LinkFields): Promise<{ id: string; deduped: boolean }> {
  const [row] = await tx<{ id: string; inserted: boolean }[]>`
    insert into public.items as i (user_id, type, url, url_normalized, title, description, site_name, author,
                                   published_at, cover_image_url, content_html, content_text, note, metadata)
    values (${userId}, 'link', ${f.url}, ${normalizeUrl(f.url)}, ${f.title ?? null}, ${f.description ?? null},
            ${f.siteName ?? null}, ${f.author ?? null}, ${f.publishedAt ?? null}, ${f.coverImageUrl ?? null},
            ${f.contentHtml ? sanitizeArticle(f.contentHtml) : null}, ${f.contentText ?? null}, ${f.note ?? null},
            ${tx.json((f.metadata ?? {}) as never)})
    on conflict (user_id, url_normalized) where type = 'link'
    do update set
      title           = coalesce(excluded.title, i.title),
      description     = coalesce(excluded.description, i.description),
      site_name       = coalesce(excluded.site_name, i.site_name),
      author          = coalesce(excluded.author, i.author),
      published_at    = coalesce(excluded.published_at, i.published_at),
      cover_image_url = coalesce(excluded.cover_image_url, i.cover_image_url),
      content_html    = coalesce(excluded.content_html, i.content_html),
      content_text    = coalesce(excluded.content_text, i.content_text),
      note            = coalesce(excluded.note, i.note),
      metadata        = i.metadata || excluded.metadata
    returning id, (xmax = 0) as inserted
  `;
  return { id: row!.id, deduped: !row!.inserted };
}

export async function updateItem(sql: Sql, userId: string, id: string, patch: ItemUpdate): Promise<Item> {
  await sql.begin(async (txRaw) => {
    const tx = txRaw as unknown as Tx;
    const [exists] = await tx`select 1 from public.items where id = ${id} and user_id = ${userId} for update`;
    if (!exists) throw notFound();

    const fields: Record<string, string | null> = {};
    if (patch.title !== undefined) fields.title = patch.title;
    if (patch.description !== undefined) fields.description = patch.description;
    if (patch.note !== undefined) fields.note = patch.note;
    if (Object.keys(fields).length) {
      await tx`update public.items set ${tx(fields)} where id = ${id} and user_id = ${userId}`;
    }

    if (patch.tags !== undefined) {
      await tx`delete from public.item_tags where item_id = ${id}`;
      if (patch.tags.length) await addTags(tx, userId, id, patch.tags);
    }
    if (patch.collectionIds !== undefined) {
      await tx`delete from public.item_collections where item_id = ${id}`;
      if (patch.collectionIds.length) await addCollections(tx, userId, id, patch.collectionIds);
    }
  });
  return getItem(sql, userId, id);
}

export async function deleteItem(sql: Sql, userId: string, id: string): Promise<void> {
  const rows = await sql<{ image_path: string | null; cover_image_path: string | null }[]>`
    delete from public.items where id = ${id} and user_id = ${userId}
    returning image_path, cover_image_path`;
  if (!rows.length) throw notFound();
  // Apaga as cópias das imagens se nenhum outro item as usa (falha aqui não desfaz a exclusão).
  await removeUnreferenced(sql, userId, [rows[0]!.image_path, rows[0]!.cover_image_path]).catch((err) =>
    console.error("media cleanup:", err),
  );
}

// ---------------------------------------------------------------------------
// Tags e coleções de um item
// ---------------------------------------------------------------------------

/** Garante que as tags existem (comparação sem maiúsculas) e devolve seus ids. */
export async function ensureTags(tx: Tx, userId: string, names: string[]): Promise<string[]> {
  if (!names.length) return [];
  await tx`
    insert into public.tags (user_id, name)
    select ${userId}, n from unnest(${names}::text[]) as n
    on conflict (user_id, lower(name)) do nothing
  `;
  const rows = await tx<{ id: string }[]>`
    select id from public.tags
    where user_id = ${userId} and lower(name) = any(${names.map((n) => n.toLowerCase())}::text[])
  `;
  return rows.map((r) => r.id);
}

async function addTags(tx: Tx, userId: string, itemId: string, names: string[]): Promise<void> {
  const ids = await ensureTags(tx, userId, names);
  await tx`
    insert into public.item_tags (item_id, tag_id)
    select ${itemId}, unnest(${ids}::uuid[])
    on conflict do nothing
  `;
}

async function addCollections(tx: Tx, userId: string, itemId: string, collectionIds: string[]): Promise<void> {
  const unique = [...new Set(collectionIds)];
  const owned = await tx<{ id: string }[]>`
    select id from public.collections where user_id = ${userId} and id = any(${unique}::uuid[])
  `;
  if (owned.length !== unique.length) throw badRequest("Uma ou mais coleções não existem");
  await tx`
    insert into public.item_collections (item_id, collection_id)
    select ${itemId}, unnest(${unique}::uuid[])
    on conflict do nothing
  `;
}
