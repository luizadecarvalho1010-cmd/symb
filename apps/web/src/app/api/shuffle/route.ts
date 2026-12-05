import { shuffleQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readQuery, route } from "@/lib/http";
import { randomItems } from "@/server/items";

export const GET = route(async ({ request, auth }) => {
  const q = readQuery(request, shuffleQuerySchema);
  return json({ items: await randomItems(getSql(), auth.userId, q) });
});
