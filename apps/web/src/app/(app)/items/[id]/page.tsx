import type { Item, ItemSummary } from "@symb/shared";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CollectionPicker } from "@/components/item/collection-picker";
import { DeleteItemButton } from "@/components/item/delete-item-button";
import { RelatedIdeas } from "@/components/item/related-ideas";
import { NoteEditor } from "@/components/item/note-editor";
import { TagEditor } from "@/components/item/tag-editor";
import { TitleEditor } from "@/components/item/title-editor";
import { getSql } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { formatDate, hostname, itemImage, itemTitle, sourceLabel, TYPE_LABEL } from "@/lib/format";
import { isUuid } from "@/lib/http";
import { sanitizeArticle } from "@/lib/sanitize";
import { requireUser } from "@/lib/session";
import { listCollections } from "@/server/collections";
import { relatedItems } from "@/server/embeddings";
import { getItem } from "@/server/items";
import { listTags } from "@/server/tags";

type Props = { params: Promise<{ id: string }> };

async function load(id: string, userId: string): Promise<Item> {
  if (!isUuid(id)) notFound();
  try {
    return await getItem(getSql(), userId, id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const user = await requireUser();
  const item = await load((await params).id, user.id);
  return { title: itemTitle(item) };
}

export default async function ItemPage({ params }: Props) {
  const user = await requireUser();
  const item = await load((await params).id, user.id);
  const sql = getSql();
  const [collections, tags, related] = await Promise.all([
    listCollections(sql, user.id),
    listTags(sql, user.id),
    relatedItems(sql, user.id, item.id, 6),
  ]);
  const image = itemImage(item);
  const source = sourceLabel(item);

  return (
    <article className="mx-auto grid max-w-[1100px] gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 space-y-8">
        <header className="space-y-4">
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="rounded-full bg-sunken px-2 py-0.5 text-ink-soft">{TYPE_LABEL[item.type]}</span>
            {source && <span>{source}</span>}
            {item.author && <span>· {item.author}</span>}
            {item.publishedAt && <span>· publicado em {formatDate(item.publishedAt)}</span>}
          </p>
          {item.type === "highlight" ? (
            <blockquote className="border-l-2 border-accent pl-5 font-serif text-[1.6rem] leading-snug sm:text-[1.9rem]">
              {item.highlightText}
            </blockquote>
          ) : (
            <TitleEditor key={item.id} id={item.id} title={item.title} placeholder={itemTitle(item)} />
          )}
          {item.highlightContext && item.highlightText && (
            <HighlightContext context={item.highlightContext} text={item.highlightText} />
          )}
          {item.url && (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[13.5px] text-accent underline-offset-4 hover:underline"
            >
              Abrir original em {hostname(item.url)} <span aria-hidden>↗</span>
            </a>
          )}
        </header>

        {image && (
          // eslint-disable-next-line @next/next/no-img-element -- imagens externas de qualquer domínio
          <img
            src={image}
            alt={item.imageAlt ?? ""}
            referrerPolicy="no-referrer"
            className={`w-full rounded-xl border border-line ${item.type === "image" ? "" : "max-h-[420px] object-cover"}`}
          />
        )}

        <NoteEditor key={item.id} id={item.id} note={item.note} />

        {item.parent && <SourceLink parent={item.parent} />}

        {item.children.length > 0 && <Highlights items={item.children} />}

        {item.description && !item.contentHtml && (
          <p className="font-serif text-[1.15rem] leading-relaxed text-ink-soft">{item.description}</p>
        )}

        {item.contentHtml ? (
          <section className="border-t border-line pt-8">
            <div className="prose-reading mx-auto max-w-[680px]" dangerouslySetInnerHTML={{ __html: sanitizeArticle(item.contentHtml) }} />
          </section>
        ) : item.contentText ? (
          <section className="prose-reading mx-auto max-w-[680px] border-t border-line pt-8">
            {item.contentText.split(/\n{2,}/).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        ) : null}
      </div>

      <aside className="space-y-7 lg:sticky lg:top-24 lg:self-start">
        <TagEditor key={item.id} id={item.id} tags={item.tags} allTags={tags.map((t) => t.name)} />
        <CollectionPicker key={item.id} id={item.id} selected={item.collections} collections={collections} />
        <RelatedIdeas itemId={item.id} status={related.status} items={related.items} />
        <div className="space-y-1 border-t border-line pt-5 text-[13px] text-muted">
          <p>Salvo em {formatDate(item.createdAt)}</p>
          {item.updatedAt !== item.createdAt && <p>Editado em {formatDate(item.updatedAt)}</p>}
          <div className="pt-3">
            <DeleteItemButton id={item.id} />
          </div>
        </div>
      </aside>
    </article>
  );
}

/** O parágrafo de onde o trecho saiu, com o trecho marcado. */
function HighlightContext({ context, text }: { context: string; text: string }) {
  const at = context.indexOf(text);
  if (at < 0 || context.trim() === text.trim()) return null;
  return (
    <p className="max-w-[680px] font-serif text-[1.05rem] leading-relaxed text-muted">
      <span className="mr-1 font-sans text-[11.5px] font-medium uppercase not-italic tracking-[0.08em]">No texto</span>
      {at > 0 && "…"}
      {context.slice(0, at)}
      <mark className="rounded-sm bg-accent-soft px-0.5 text-ink">{text}</mark>
      {context.slice(at + text.length)}…
    </p>
  );
}

function SourceLink({ parent }: { parent: ItemSummary }) {
  return (
    <Link
      href={`/items/${parent.id}`}
      className="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface px-4 py-3 transition hover:shadow-card"
    >
      <span className="min-w-0">
        <span className="block text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">Da página</span>
        <span className="block truncate font-serif text-[1.05rem]">{itemTitle(parent)}</span>
      </span>
      <span aria-hidden className="text-muted">→</span>
    </Link>
  );
}

function Highlights({ items }: { items: ItemSummary[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">
        Destaques desta página ({items.length})
      </h2>
      <ul className="space-y-3">
        {items.map((h) => (
          <li key={h.id}>
            <Link
              href={`/items/${h.id}`}
              className="block border-l-2 border-accent/60 py-1 pl-4 font-serif text-[1.08rem] leading-relaxed transition hover:border-accent"
            >
              {h.highlightText}
              {h.note && <span className="mt-1 block font-sans text-[13px] text-muted">— {h.note}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
