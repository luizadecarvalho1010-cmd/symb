import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CollectionHeader } from "@/components/collections/collection-header";
import { LibraryGrid } from "@/components/library-grid";
import { getSql } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { isUuid } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getCollection } from "@/server/collections";
import { listItems } from "@/server/items";

type Props = { params: Promise<{ id: string }> };

async function load(id: string, userId: string) {
  if (!isUuid(id)) notFound();
  try {
    return await getCollection(getSql(), userId, id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const user = await requireUser();
  return { title: (await load((await params).id, user.id)).name };
}

export default async function CollectionPage({ params }: Props) {
  const user = await requireUser();
  const collection = await load((await params).id, user.id);
  const page = await listItems(getSql(), user.id, { collection: collection.id, limit: 30 });

  return (
    <div className="space-y-8">
      <Link href="/collections" className="text-[13px] text-muted hover:text-ink">
        ← Coleções
      </Link>
      <CollectionHeader collection={collection} />
      {page.items.length === 0 ? (
        <p className="py-16 text-center font-serif text-lg italic text-muted">
          Coleção vazia. Abra um item e escolha esta coleção na lateral.
        </p>
      ) : (
        <LibraryGrid initial={page} query={`collection=${collection.id}`} />
      )}
    </div>
  );
}
