import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import TurndownService from "turndown";
import type { Sql } from "@/lib/db";
import { readImage } from "./media";

/**
 * Exportação completa da biblioteca, em streaming (funciona com qualquer tamanho).
 * - JSON: um arquivo com tudo, inclusive o HTML dos artigos.
 * - Markdown: um .zip com um arquivo por item (front-matter YAML) + um arquivo por coleção,
 *   com links [[wiki]] entre eles (abre direto no Obsidian).
 */

const BATCH = 200;
const encoder = new TextEncoder();

type Row = Record<string, unknown>;

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

function exportQuery(sql: Sql, userId: string) {
  return sql<Row[]>`
    select i.id, i.type, i.url, i.title, i.description, i.site_name, i.author, i.published_at,
      i.cover_image_url, i.cover_image_path, i.image_url, i.image_path, i.image_alt,
      i.content_html, i.content_text, i.highlight_text, i.highlight_context, i.note,
      i.parent_id, i.metadata, i.created_at, i.updated_at,
      p.title as parent_title, p.type as parent_type, p.created_at as parent_created_at,
      p.highlight_text as parent_highlight_text, p.note as parent_note,
      coalesce((select array_agg(t.name order by lower(t.name))
                from public.item_tags it join public.tags t on t.id = it.tag_id
                where it.item_id = i.id), '{}') as tags,
      coalesce((select array_agg(c.name order by lower(c.name))
                from public.item_collections ic join public.collections c on c.id = ic.collection_id
                where ic.item_id = i.id), '{}') as collections,
      coalesce((select array_agg(ic.collection_id)
                from public.item_collections ic where ic.item_id = i.id), '{}') as collection_ids
    from public.items i
    left join public.items p on p.id = i.parent_id
    where i.user_id = ${userId}
    order by i.created_at asc, i.id asc
  `;
}

function toExportItem(r: Row) {
  return {
    id: r.id,
    type: r.type,
    url: r.url,
    title: r.title,
    description: r.description,
    siteName: r.site_name,
    author: r.author,
    publishedAt: iso(r.published_at),
    coverImageUrl: r.cover_image_url,
    coverImagePath: r.cover_image_path,
    imageUrl: r.image_url,
    imagePath: r.image_path,
    imageAlt: r.image_alt,
    highlightText: r.highlight_text,
    highlightContext: r.highlight_context,
    note: r.note,
    contentHtml: r.content_html,
    contentText: r.content_text,
    parentId: r.parent_id,
    tags: r.tags,
    collectionIds: r.collection_ids,
    metadata: r.metadata,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

export async function* exportJson(sql: Sql, userId: string): AsyncGenerator<Uint8Array> {
  const [collections, tags] = await Promise.all([
    sql<Row[]>`
      select c.id, c.name, c.description, c.cover_item_id as "coverItemId",
             c.created_at as "createdAt", c.updated_at as "updatedAt"
      from public.collections c where c.user_id = ${userId} order by c.created_at`,
    sql<Row[]>`select t.id, t.name from public.tags t where t.user_id = ${userId} order by lower(t.name)`,
  ]);

  const header = {
    format: "symb-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    collections: [...collections],
    tags: [...tags],
  };
  // Abre o objeto, mas deixa "items" para o final, em streaming.
  const head = JSON.stringify(header, null, 2);
  yield encoder.encode(`${head.slice(0, -2)},\n  "items": [`);

  let first = true;
  for await (const rows of exportQuery(sql, userId).cursor(BATCH)) {
    let chunk = "";
    for (const r of rows) {
      chunk += `${first ? "\n" : ",\n"}    ${JSON.stringify(toExportItem(r))}`;
      first = false;
    }
    yield encoder.encode(chunk);
  }
  yield encoder.encode(`${first ? "" : "\n  "}]\n}\n`);
}

// ---------------------------------------------------------------------------
// Markdown (.zip)
// ---------------------------------------------------------------------------

export function slugify(text: string, max = 60): string {
  const slug = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.slice(0, max).replace(/-+$/g, "");
}

/** Título legível para qualquer item, mesmo os que não têm título. */
export function displayTitle(r: { type?: unknown; title?: unknown; highlight_text?: unknown; note?: unknown }): string {
  const firstWords = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().split(" ").slice(0, 10).join(" ");
  if (r.title) return String(r.title);
  if (r.type === "highlight" && r.highlight_text) return firstWords(r.highlight_text);
  if (r.note) return firstWords(r.note);
  return { link: "Link", highlight: "Destaque", image: "Imagem", note: "Nota" }[String(r.type)] ?? "Item";
}

/** Nome de arquivo estável: data + título + começo do id (único mesmo com títulos repetidos). */
export function itemFileName(r: Parameters<typeof displayTitle>[0] & { id: unknown; created_at: unknown }): string {
  const date = new Date(r.created_at as string).toISOString().slice(0, 10);
  const slug = slugify(displayTitle(r)) || String(r.type);
  return `${date}-${slug}-${String(r.id).slice(0, 8)}`;
}

const yamlString = (v: unknown) => JSON.stringify(String(v)); // string JSON é YAML válido
const yamlList = (v: string[]) => `[${v.map(yamlString).join(", ")}]`;
const quote = (text: string) =>
  text
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

let turndown: TurndownService | null = null;
function htmlToMarkdown(html: string): string {
  turndown ??= new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
  try {
    return turndown.turndown(html);
  } catch {
    return "";
  }
}

export function itemToMarkdown(r: Row): string {
  const fm: string[] = ["---", `id: ${r.id}`, `type: ${r.type}`, `title: ${yamlString(displayTitle(r))}`];
  if (r.url) fm.push(`url: ${yamlString(r.url)}`);
  if (r.site_name) fm.push(`site: ${yamlString(r.site_name)}`);
  if (r.author) fm.push(`author: ${yamlString(r.author)}`);
  if (r.published_at) fm.push(`published: ${iso(r.published_at)}`);
  fm.push(`saved: ${iso(r.created_at)}`);
  const tags = (r.tags as string[]) ?? [];
  const collections = (r.collections as string[]) ?? [];
  if (tags.length) fm.push(`tags: ${yamlList(tags)}`);
  if (collections.length) fm.push(`collections: ${yamlList(collections)}`);
  if (r.parent_id) {
    const parentFile = itemFileName({
      id: r.parent_id,
      type: r.parent_type,
      title: r.parent_title,
      highlight_text: r.parent_highlight_text,
      note: r.parent_note,
      created_at: r.parent_created_at,
    });
    fm.push(`parent: ${yamlString(`[[${parentFile}]]`)}`);
  }
  fm.push("---", "");

  const body: string[] = [`# ${displayTitle(r)}`, ""];
  const local = (path: unknown) => `../midia/${String(path).split("/").pop()}`;
  if (r.type === "image" && (r.image_path || r.image_url)) {
    body.push(`![${String(r.image_alt ?? "")}](${r.image_path ? local(r.image_path) : String(r.image_url)})`, "");
  }
  if (r.type === "link" && (r.cover_image_path || r.cover_image_url)) {
    body.push(`![](${r.cover_image_path ? local(r.cover_image_path) : String(r.cover_image_url)})`, "");
  }
  if (r.highlight_text) body.push(quote(String(r.highlight_text)), "");
  if (r.description && r.type === "link") body.push(`*${String(r.description).replace(/\s+/g, " ").trim()}*`, "");
  if (r.note) body.push("## Nota", "", String(r.note), "");
  if (r.content_html || r.content_text) {
    const content = r.content_html ? htmlToMarkdown(String(r.content_html)) : String(r.content_text);
    if (content.trim()) body.push("## Conteúdo", "", content.trim(), "");
  }
  return fm.join("\n") + "\n" + body.join("\n");
}

export async function* exportMarkdownZip(sql: Sql, userId: string): AsyncGenerator<Uint8Array> {
  const queue: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else queue.push(chunk);
  });
  const addFile = (path: string, content: string) => {
    const file = new ZipDeflate(path, { level: 6 });
    zip.add(file);
    file.push(strToU8(content), true);
  };
  function* drain() {
    if (failure) throw failure;
    while (queue.length) yield queue.shift()!;
  }

  const addedMedia = new Set<string>();
  addFile(
    "symb/LEIA-ME.md",
    `# Exportação do symb\n\nGerada em ${new Date().toISOString()}.\n\n` +
      "- `itens/`: um arquivo Markdown por item, com metadados no cabeçalho (front-matter YAML).\n" +
      "- `colecoes/`: um arquivo por coleção, com links `[[...]]` para os itens.\n" +
      "- `midia/`: cópias das imagens salvas (referenciadas pelos itens).\n\n" +
      "Para uma cópia completa e reimportável (incluindo o HTML dos artigos), use a exportação JSON.\n",
  );
  yield* drain();

  for await (const rows of exportQuery(sql, userId).cursor(BATCH)) {
    for (const r of rows) {
      addFile(`symb/itens/${itemFileName(r as never)}.md`, itemToMarkdown(r));
      for (const path of [r.image_path, r.cover_image_path]) {
        if (typeof path !== "string" || addedMedia.has(path)) continue;
        addedMedia.add(path);
        const image = await readImage(path);
        if (!image) continue;
        // Imagens já são comprimidas: entram no zip sem recomprimir.
        const file = new ZipPassThrough(`symb/midia/${path.split("/").pop()}`);
        zip.add(file);
        file.push(new Uint8Array(image.bytes), true);
      }
    }
    yield* drain();
  }

  const collections = await sql<Row[]>`
    select c.id, c.name, c.description,
      coalesce((
        select json_agg(json_build_object('id', i.id, 'type', i.type, 'title', i.title,
                 'highlight_text', i.highlight_text, 'note', i.note, 'created_at', i.created_at)
               order by ic.added_at)
        from public.item_collections ic join public.items i on i.id = ic.item_id
        where ic.collection_id = c.id
      ), '[]'::json) as items
    from public.collections c where c.user_id = ${userId} order by lower(c.name)
  `;
  const usedNames = new Set<string>();
  for (const c of collections) {
    let name = slugify(String(c.name)) || "colecao";
    while (usedNames.has(name)) name += `-${String(c.id).slice(0, 4)}`;
    usedNames.add(name);
    const items = c.items as Row[];
    const lines = [
      "---",
      `id: ${c.id}`,
      `name: ${yamlString(c.name)}`,
      "---",
      "",
      `# ${String(c.name)}`,
      "",
      ...(c.description ? [String(c.description), ""] : []),
      ...items.map((i) => `- [[${itemFileName(i as never)}|${displayTitle(i as never).replace(/[|\]]/g, " ")}]]`),
      "",
    ];
    addFile(`symb/colecoes/${name}.md`, lines.join("\n"));
    yield* drain();
  }

  zip.end();
  yield* drain();
}

/** Converte um gerador assíncrono em ReadableStream (com backpressure). */
export function toStream(gen: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await gen.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await gen.return(undefined);
    },
  });
}
