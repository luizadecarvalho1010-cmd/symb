import { shuffleQuerySchema } from "@symb/shared";
import type { Metadata } from "next";
import { EmptyLibrary } from "@/components/empty-library";
import { ShuffleView } from "@/components/shuffle/shuffle-view";
import { getSql } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { itemTitle } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { shuffleFrom } from "@/server/embeddings";
import { getItem, randomItems } from "@/server/items";

export const metadata: Metadata = { title: "Shuffle" };
export const dynamic = "force-dynamic";

export default async function ShufflePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await requireUser();
  const sql = getSql();
  const parsed = shuffleQuerySchema.safeParse({ from: (await searchParams).from });
  const from = parsed.success ? parsed.data.from : undefined;

  if (from) {
    try {
      const origin = await getItem(sql, user.id, from);
      const { status, items } = await shuffleFrom(sql, user.id, from, 6);
      return (
        <ShuffleView
          initial={items}
          origin={{ id: origin.id, title: itemTitle(origin), pending: status !== "ready" }}
        />
      );
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404)) throw err;
    }
  }

  const items = await randomItems(sql, user.id, { n: 6 });
  if (items.length === 0) return <EmptyLibrary />;
  return <ShuffleView initial={items} />;
}
