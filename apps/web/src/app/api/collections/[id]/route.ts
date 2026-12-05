import { collectionUpdateSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, noContent, readJson, route } from "@/lib/http";
import { idParam } from "@/lib/params";
import { deleteCollection, getCollection, updateCollection } from "@/server/collections";

type P = { id: string };

export const GET = route<P>(async ({ auth, params }) =>
  json(await getCollection(getSql(), auth.userId, idParam(params.id, "Coleção"))),
);

export const PATCH = route<P>(async ({ request, auth, params }) => {
  const id = idParam(params.id, "Coleção");
  const patch = await readJson(request, collectionUpdateSchema);
  return json(await updateCollection(getSql(), auth.userId, id, patch));
});

export const DELETE = route<P>(async ({ auth, params }) => {
  await deleteCollection(getSql(), auth.userId, idParam(params.id, "Coleção"));
  return noContent();
});
