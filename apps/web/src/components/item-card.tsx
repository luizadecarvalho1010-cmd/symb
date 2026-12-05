import Link from "next/link";
import type { ItemSummary, SearchHit } from "@symb/shared";
import { formatDate, itemImage, itemTitle, sourceLabel } from "@/lib/format";
import { Marked } from "./marked";

/** Card do grid. Cada tipo tem um tratamento próprio, todos no mesmo tom calmo. */
export function ItemCard({ item }: { item: ItemSummary }) {
  return (
    <Link
      href={`/items/${item.id}`}
      className={`group block overflow-hidden rounded-xl border border-line transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-card ${
        item.type === "note" ? "bg-note" : "bg-surface"
      }`}
      data-item-type={item.type}
    >
      {item.type === "link" && <LinkBody item={item} />}
      {item.type === "highlight" && <HighlightBody item={item} />}
      {item.type === "image" && <ImageBody item={item} />}
      {item.type === "note" && <NoteBody item={item} />}
    </Link>
  );
}

function LinkBody({ item }: { item: ItemSummary }) {
  const image = itemImage(item);
  // Numa busca, o trecho do artigo onde o termo aparece substitui o resumo.
  const snippet = (item as Partial<SearchHit>).snippet;
  return (
    <>
      {image && <CardImage src={image} alt="" className="aspect-[16/9] w-full object-cover" />}
      <div className="space-y-2 p-4">
        <Meta item={item} />
        <h3 className="font-serif text-[1.12rem] leading-snug text-ink">
          <Marked text={itemTitle(item)} />
        </h3>
        {snippet ? (
          <p className="line-clamp-4 text-[13.5px] leading-relaxed text-muted" data-testid="search-snippet">
            <Marked text={snippet} />
          </p>
        ) : (
          item.excerpt && (
            <p className="line-clamp-3 text-[13.5px] leading-relaxed text-muted">
              <Marked text={item.excerpt} />
            </p>
          )
        )}
        <NoteSnippet note={item.note} />
        <Footer item={item} />
      </div>
    </>
  );
}

function HighlightBody({ item }: { item: ItemSummary }) {
  return (
    <div className="space-y-3 p-5">
      <blockquote className="border-l-2 border-accent pl-4 font-serif text-[1.15rem] leading-relaxed text-ink line-clamp-[12]">
        <Marked text={item.highlightText} />
      </blockquote>
      <p className="truncate text-[12.5px] text-muted">
        {item.title && (
          <span className="text-ink-soft">
            <Marked text={item.title} />
          </span>
        )}
        {item.title && sourceLabel(item) && " · "}
        {sourceLabel(item)}
      </p>
      <NoteSnippet note={item.note} />
      <Footer item={item} />
    </div>
  );
}

function ImageBody({ item }: { item: ItemSummary }) {
  const image = itemImage(item);
  return (
    <>
      {image && <CardImage src={image} alt={item.imageAlt ?? ""} className="w-full bg-sunken object-cover" />}
      {(item.note || item.title || item.tags.length > 0) && (
        <div className="space-y-2 p-4">
          {item.title && (
            <p className="truncate text-[13px] text-ink-soft">
              <Marked text={item.title} />
            </p>
          )}
          <NoteSnippet note={item.note} />
          <Footer item={item} />
        </div>
      )}
    </>
  );
}

function NoteBody({ item }: { item: ItemSummary }) {
  return (
    <div className="space-y-2 p-5">
      {item.title && (
        <h3 className="font-serif text-[1.12rem] font-medium leading-snug">
          <Marked text={item.title} />
        </h3>
      )}
      <p className="line-clamp-[10] whitespace-pre-line font-serif text-[1.05rem] leading-relaxed text-ink-soft">
        <Marked text={item.note} />
      </p>
      <Footer item={item} />
    </div>
  );
}

function Meta({ item }: { item: ItemSummary }) {
  const source = sourceLabel(item);
  if (!source) return null;
  return <p className="truncate text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">{source}</p>;
}

function NoteSnippet({ note }: { note: string | null }) {
  if (!note) return null;
  return (
    <p className="line-clamp-3 rounded-md bg-note px-3 py-2 text-[13px] leading-relaxed text-ink-soft">
      <Marked text={note} />
    </p>
  );
}

function Footer({ item }: { item: ItemSummary }) {
  const tags = item.tags.slice(0, 3);
  return (
    <div className="flex items-center gap-2 pt-1 text-[11.5px] text-muted">
      <span className="shrink-0">{formatDate(item.createdAt)}</span>
      {tags.map((t) => (
        <span key={t.id} className="truncate rounded-full bg-sunken px-2 py-0.5">
          <Marked text={t.name} />
        </span>
      ))}
      {item.tags.length > 3 && <span>+{item.tags.length - 3}</span>}
    </div>
  );
}

function CardImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- imagens externas de qualquer domínio
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" className={className} />;
}
