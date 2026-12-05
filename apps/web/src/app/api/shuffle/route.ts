import { shuffleQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readQuery, route } from "@/lib/http";
import { shuffleFrom } from "@/server/embeddings";
import { randomItems } from "@/server/items";

export const GET = route(async ({ request, auth }) => {
  const q = readQuery(request, shuffleQuerySchema);
  if (q.from) return json(await shuffleFrom(getSql(), auth.userId, q.from, q.n));
  return json({ items: await randomItems(getSql(), auth.userId, q) });
});
