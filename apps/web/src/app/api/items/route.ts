import { itemCreateSchema, itemListQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readJson, readQuery, route } from "@/lib/http";
import { createItem, listItems } from "@/server/items";

export const GET = route(async ({ request, auth }) => {
  const query = readQuery(request, itemListQuerySchema);
  return json(await listItems(getSql(), auth.userId, query));
});

export const POST = route(async ({ request, auth }) => {
  const input = await readJson(request, itemCreateSchema);
  const result = await createItem(getSql(), auth.userId, input);
  return json(result, result.deduped ? 200 : 201);
});
