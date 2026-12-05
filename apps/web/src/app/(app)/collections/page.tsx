import type { Metadata } from "next";
import Link from "next/link";
import { NewCollectionForm } from "@/components/collections/new-collection-form";
import { getSql } from "@/lib/db";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { listCollections } from "@/server/collections";

export const metadata: Metadata = { title: "Coleções" };

export default async function CollectionsPage() {
  const user = await requireUser();
  const sql = getSql();
  const collections = await listCollections(sql, user.id);

  // Até 3 imagens por coleção para a capa (a capa escolhida vem primeiro).
  const previews = await sql<{ collection_id: string; images: string[] }[]>`
    select c.id as collection_id,
      coalesce(array(
        select coalesce(
          case when i.type = 'image' then coalesce('/api/media/' || i.image_path, i.image_url) end,
          '/api/media/' || i.cover_image_path, i.cover_image_url)
        from public.item_collections ic join public.items i on i.id = ic.item_id
        where ic.collection_id = c.id
          and coalesce(
          case when i.type = 'image' then coalesce('/api/media/' || i.image_path, i.image_url) end,
          '/api/media/' || i.cover_image_path, i.cover_image_url) is not null
        order by (i.id = c.cover_item_id) desc, ic.added_at desc
        limit 3
      ), '{}') as images
    from public.collections c where c.user_id = ${user.id}
  `;
  const imagesBy = new Map(previews.map((p) => [p.collection_id, p.images]));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-[2rem] tracking-tight">Coleções</h1>
        <NewCollectionForm />
      </div>
      {collections.length === 0 ? (
        <p className="py-20 text-center font-serif text-lg italic text-muted">
          Coleções são quadros que você monta com o que salvou. Crie a primeira acima.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {collections.map((c) => {
            const images = imagesBy.get(c.id) ?? [];
            return (
              <li key={c.id}>
                <Link
                  href={`/collections/${c.id}`}
                  className="group block overflow-hidden rounded-xl border border-line bg-surface transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-card"
                >
                  <div className="grid aspect-[16/9] grid-cols-3 grid-rows-2 gap-px bg-line">
                    {images.length === 0 ? (
                      <div className="col-span-3 row-span-2 grid place-items-center bg-sunken font-serif text-3xl text-muted/60">
                        {c.name.slice(0, 1).toUpperCase()}
                      </div>
                    ) : (
                      images.map((src, i) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={i}
                          src={src}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className={`h-full min-h-0 w-full bg-sunken object-cover ${
                            images.length === 1
                              ? "col-span-3 row-span-2"
                              : i === 0
                                ? "col-span-2 row-span-2"
                                : images.length === 2
                                  ? "row-span-2"
                                  : ""
                          }`}
                        />
                      ))
                    )}
                  </div>
                  <div className="space-y-1 p-4">
                    <h2 className="font-serif text-[1.15rem]">{c.name}</h2>
                    {c.description && <p className="line-clamp-2 text-[13px] text-muted">{c.description}</p>}
                    <p className="text-[12px] text-muted">{plural(c.itemCount, "item", "itens")}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
