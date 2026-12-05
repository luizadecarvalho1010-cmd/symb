import { foldText, parseSearch, type SearchHit, type SearchPage, type SearchQuery } from "@symb/shared";
import type { Sql } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { summaryColumns, toSummary } from "./items";

/**
 * Busca de texto em tudo o que foi salvo: título, tags, trechos, notas, descrição,
 * texto alternativo, site, autor e o texto completo dos artigos. Sem acentos, por relevância.
 */

const SNIPPET_BEFORE = 110;
const SNIPPET_LENGTH = 300;
const FUZZY_MIN = 0.45;
const TITLE_BONUS = 0.5;

type Row = Record<string, unknown>;

/**
 * Ordem dos resultados:
 * - "rank": relevância completa do Postgres. Precisa ler o índice de cada resultado inteiro,
 *   então só é usada até RANK_LIMIT resultados (com 20 mil, levaria segundos);
 * - "tier": acima disso, primeiro os que têm o termo no título, tags, trechos, notas ou
 *   descrição, depois os que só o têm no texto do artigo; em cada grupo, os mais novos antes.
 */
type Order = "rank" | "tier";
const RANK_LIMIT = 2000;

function encodeCursor(offset: number, order: Order) {
  return Buffer.from(`o:${offset}:${order}`, "utf8").toString("base64url");
}
function decodeCursor(cursor: string): { offset: number; order: Order } {
  const m = /^o:(\d{1,7}):(rank|tier)$/.exec(Buffer.from(cursor, "base64url").toString("utf8"));
  if (!m) throw badRequest("Cursor inválido");
  return { offset: Number(m[1]), order: m[2] as Order };
}

/** Corta o trecho em limite de palavra e põe reticências onde o texto continua. */
export function cleanSnippet(raw: string, startsAtBeginning: boolean, endsAtEnd: boolean): string {
  let s = raw.replace(/\s+/g, " ");
  if (!startsAtBeginning) s = s.replace(/^\S*\s/, "");
  if (!endsAtEnd) s = s.replace(/\s\S*$/, "");
  s = s.trim();
  return `${startsAtBeginning ? "" : "…"}${s}${endsAtEnd ? "" : "…"}`;
}

function filters(sql: Sql, q: SearchQuery) {
  return sql`
    ${q.type ? sql`and i.type = ${q.type}` : sql``}
    ${q.collection
      ? sql`and exists (select 1 from public.item_collections ic where ic.item_id = i.id and ic.collection_id = ${q.collection})`
      : sql``}
    ${q.tag ? sql`and exists (select 1 from public.item_tags it where it.item_id = i.id and it.tag_id = ${q.tag})` : sql``}
  `;
}

function toHit(r: Row): SearchHit {
  const pos = Number(r.snippet_pos ?? 0);
  const raw = r.snippet_raw == null ? null : String(r.snippet_raw);
  return {
    ...toSummary(r),
    snippet: raw && pos > 0 ? cleanSnippet(raw, pos <= SNIPPET_BEFORE + 1, Boolean(r.snippet_at_end)) : null,
  };
}

export async function searchItems(
  sql: Sql,
  userId: string,
  q: SearchQuery,
  opts: { rankLimit?: number } = {},
): Promise<SearchPage> {
  const parsed = parseSearch(q.q);
  const empty: SearchPage = { items: [], nextCursor: null, total: 0, approximate: false, terms: parsed.highlight };
  if (!parsed.tsquery) return empty;

  // Palavra mais longa: é por ela que se acha o trecho do artigo a mostrar.
  const needle = parsed.highlight[0] ?? "";
  const tsq = sql`to_tsquery('simple', public.immutable_unaccent(${parsed.tsquery}))`;
  const strong = sql`to_tsquery('simple', public.immutable_unaccent(${parsed.tsqueryStrong}))`;

  let offset = 0;
  let order: Order;
  let total: number | null = null;
  if (q.cursor) ({ offset, order } = decodeCursor(q.cursor));
  else {
    const [count] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.items i
      where i.user_id = ${userId} and i.search_tsv @@ ${tsq} ${filters(sql, q)}`;
    total = count?.n ?? 0;
    order = total > (opts.rankLimit ?? RANK_LIMIT) ? "tier" : "rank";
  }

  // Bônus quando o termo está no título do próprio item (num destaque, o título é o da página).
  const titleHit = sql`(i.type <> 'highlight'
    and to_tsvector('simple', public.immutable_unaccent(coalesce(i.title, ''))) @@ ${tsq})`;
  const score =
    order === "rank"
      ? // Relevância do Postgres (pesos: título/tags/trecho/nota > descrição > texto).
        sql`ts_rank(i.search_tsv, ${tsq}) + case when ${titleHit} then ${TITLE_BONUS}::real else 0 end`
      : sql`(case when ${titleHit} then 2 when i.search_tsv @@ ${strong} then 1 else 0 end)::real`;

  const rows =
    total === 0
      ? []
      : await sql<Row[]>`
      with hits as (
        select i.id, i.created_at, ${score} as rank
        from public.items i
        where i.user_id = ${userId} and i.search_tsv @@ ${tsq} ${filters(sql, q)}
        order by rank desc, i.created_at desc, i.id desc
        limit ${q.limit + 1} offset ${offset}
      )
      select ${summaryColumns(sql)}, h.rank, s.pos as snippet_pos,
        case when s.pos > 0 then substr(i.content_text, greatest(1, s.pos - ${SNIPPET_BEFORE}), ${SNIPPET_LENGTH}) end as snippet_raw,
        case when s.pos > 0 then greatest(1, s.pos - ${SNIPPET_BEFORE}) + ${SNIPPET_LENGTH} > length(i.content_text) end as snippet_at_end
      from hits h
      join public.items i on i.id = h.id
      cross join lateral (
        select case when ${needle} <> '' and i.content_text is not null
          then regexp_instr(lower(public.immutable_unaccent(left(i.content_text, 200000))), '\\m' || ${needle})
          else 0 end as pos
      ) s
      order by h.rank desc, h.created_at desc, h.id desc
    `;

  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;

  if (offset === 0 && page.length === 0) {
    const approximate = await fuzzySearch(sql, userId, q, parsed);
    if (approximate.length) return { ...empty, items: approximate, total: approximate.length, approximate: true };
  }

  return {
    items: page.map(toHit),
    nextCursor: hasMore ? encodeCursor(offset + q.limit, order) : null,
    total,
    approximate: false,
    terms: parsed.highlight,
  };
}

/**
 * Nenhum resultado exato: tenta por semelhança (trigramas), para erros de digitação
 * ("atencão", "jardin"). Compara com título, trecho e nota.
 */
async function fuzzySearch(sql: Sql, userId: string, q: SearchQuery, parsed: ReturnType<typeof parseSearch>) {
  const text = parsed.groups
    .flat()
    .filter((t) => !t.negate)
    .flatMap((t) => t.words)
    .map(foldText)
    .join(" ");
  if (text.length < 3) return [];
  const field = (col: string) =>
    sql`extensions.word_similarity(${text}, lower(public.immutable_unaccent(coalesce(${sql(col)}, ''))))`;
  const rows = await sql<Row[]>`
    select * from (
      select ${summaryColumns(sql)},
        greatest(${field("title")}, ${field("highlight_text")}, ${field("note")}, ${field("tag_names")}) as sim
      from public.items i
      where i.user_id = ${userId} ${filters(sql, q)}
    ) r
    where r.sim >= ${FUZZY_MIN}::real
    order by r.sim desc, r.created_at desc
    limit ${q.limit}
  `;
  return rows.map((r) => ({ ...toSummary(r), snippet: null }));
}
