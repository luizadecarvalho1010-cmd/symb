import type { ItemSummary } from "@symb/shared";
import Link from "next/link";
import { itemImage, itemTitle, sourceLabel } from "@/lib/format";
import { RefreshWhenIndexed } from "./refresh-when-indexed";

/** Ideias relacionadas: itens de sentido parecido, vindos de outras fontes. */
export function RelatedIdeas({
  itemId,
  status,
  items,
}: {
  itemId: string;
  status: "ready" | "pending" | "unavailable";
  items: ItemSummary[];
}) {
  return (
    <section className="space-y-3 border-t border-line pt-5" aria-labelledby="related-title">
      <h2 id="related-title" className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">
        Ideias relacionadas
      </h2>
      {status === "pending" && (
        <>
          <p className="text-[13px] leading-relaxed text-muted">
            As conexões aparecem assim que este item for indexado (leva alguns segundos com o app aberto).
          </p>
          <RefreshWhenIndexed />
        </>
      )}
      {status === "unavailable" && (
        <p className="text-[13px] leading-relaxed text-muted">Sem texto suficiente para achar conexões.</p>
      )}
      {status === "ready" && items.length === 0 && (
        <p className="text-[13px] leading-relaxed text-muted">Nada parecido ainda. Conforme a biblioteca cresce, as conexões aparecem.</p>
      )}
      {items.length > 0 && (
        <>
          <ul className="space-y-1" data-testid="related-ideas">
            {items.map((r) => (
              <li key={r.id}>
                <RelatedEntry item={r} />
              </li>
            ))}
          </ul>
          <Link
            href={`/shuffle?from=${itemId}`}
            className="inline-flex items-center gap-1.5 text-[13px] text-accent underline-offset-4 hover:underline"
          >
            Embaralhar a partir daqui <span aria-hidden>→</span>
          </Link>
        </>
      )}
    </section>
  );
}

function RelatedEntry({ item }: { item: ItemSummary }) {
  const image = item.type === "image" ? itemImage(item) : null;
  const source = sourceLabel(item);
  return (
    <Link
      href={`/items/${item.id}`}
      className="-mx-2 flex gap-3 rounded-lg px-2 py-2 transition hover:bg-sunken"
      data-item-type={item.type}
    >
      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- imagens externas de qualquer domínio
        <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-12 shrink-0 rounded-md object-cover" />
      )}
      <span className="min-w-0 space-y-0.5">
        {item.type === "highlight" ? (
          <span className="line-clamp-3 border-l-2 border-accent/60 pl-2.5 font-serif text-[14.5px] leading-snug text-ink">
            {item.highlightText}
          </span>
        ) : item.type === "note" ? (
          <span className="line-clamp-3 font-serif text-[14.5px] leading-snug text-ink-soft">{item.title || item.note}</span>
        ) : (
          <span className="line-clamp-2 font-serif text-[14.5px] leading-snug text-ink">{itemTitle(item)}</span>
        )}
        {source && <span className="block truncate text-[11.5px] text-muted">{source}</span>}
      </span>
    </Link>
  );
}
