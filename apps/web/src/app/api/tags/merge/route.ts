import { tagMergeSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readJson, route } from "@/lib/http";
import { mergeTags } from "@/server/tags";

export const POST = route(async ({ request, auth }) => {
  const { sourceIds, targetId } = await readJson(request, tagMergeSchema);
  return json(await mergeTags(getSql(), auth.userId, sourceIds, targetId));
});
