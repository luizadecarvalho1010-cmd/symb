import { searchQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readQuery, route } from "@/lib/http";
import { searchItems } from "@/server/search";

export const GET = route(async ({ request, auth }) => {
  const query = readQuery(request, searchQuerySchema);
  return json(await searchItems(getSql(), auth.userId, query));
});
