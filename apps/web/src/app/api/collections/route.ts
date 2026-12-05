import { collectionCreateSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readJson, route } from "@/lib/http";
import { createCollection, listCollections } from "@/server/collections";

export const GET = route(async ({ auth }) => json({ collections: await listCollections(getSql(), auth.userId) }));

export const POST = route(async ({ request, auth }) => {
  const input = await readJson(request, collectionCreateSchema);
  return json(await createCollection(getSql(), auth.userId, input), 201);
});
