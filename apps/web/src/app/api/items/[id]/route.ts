import { itemUpdateSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, noContent, readJson, route } from "@/lib/http";
import { idParam } from "@/lib/params";
import { deleteItem, getItem, updateItem } from "@/server/items";

type P = { id: string };

export const GET = route<P>(async ({ auth, params }) => json(await getItem(getSql(), auth.userId, idParam(params.id))));

export const PATCH = route<P>(async ({ request, auth, params }) => {
  const id = idParam(params.id);
  const patch = await readJson(request, itemUpdateSchema);
  return json(await updateItem(getSql(), auth.userId, id, patch));
});

export const DELETE = route<P>(async ({ auth, params }) => {
  await deleteItem(getSql(), auth.userId, idParam(params.id));
  return noContent();
});
