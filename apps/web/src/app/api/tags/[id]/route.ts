import { tagRenameSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, noContent, readJson, route } from "@/lib/http";
import { idParam } from "@/lib/params";
import { deleteTag, renameTag } from "@/server/tags";

type P = { id: string };

export const PATCH = route<P>(async ({ request, auth, params }) => {
  const id = idParam(params.id, "Tag");
  const { name } = await readJson(request, tagRenameSchema);
  return json(await renameTag(getSql(), auth.userId, id, name));
});

export const DELETE = route<P>(async ({ auth, params }) => {
  await deleteTag(getSql(), auth.userId, idParam(params.id, "Tag"));
  return noContent();
});
