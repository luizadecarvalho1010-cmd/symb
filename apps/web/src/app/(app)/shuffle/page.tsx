import type { Metadata } from "next";
import { EmptyLibrary } from "@/components/empty-library";
import { ShuffleView } from "@/components/shuffle/shuffle-view";
import { getSql } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { randomItems } from "@/server/items";

export const metadata: Metadata = { title: "Shuffle" };
export const dynamic = "force-dynamic";

export default async function ShufflePage() {
  const user = await requireUser();
  const items = await randomItems(getSql(), user.id, { n: 6 });
  if (items.length === 0) return <EmptyLibrary />;
  return <ShuffleView initial={items} />;
}
