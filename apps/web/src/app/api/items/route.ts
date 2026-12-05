import { itemCreateSchema, itemListQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readJson, readQuery, route } from "@/lib/http";
import { runAfterResponse } from "@/lib/background";
import { createItem, listItems } from "@/server/items";
import { copyItemMedia } from "@/server/media";

export const GET = route(async ({ request, auth }) => {
  const query = readQuery(request, itemListQuerySchema);
  return json(await listItems(getSql(), auth.userId, query));
});

export const POST = route(async ({ request, auth }) => {
  const input = await readJson(request, itemCreateSchema);
  const sql = getSql();
  const result = await createItem(sql, auth.userId, input);
  const { item } = result;
  if ((item.imageUrl && !item.imagePath) || (item.coverImageUrl && !item.coverImagePath)) {
    await runAfterResponse(() => copyItemMedia(sql, auth.userId, item.id));
  }
  return json(result, result.deduped ? 200 : 201);
});
