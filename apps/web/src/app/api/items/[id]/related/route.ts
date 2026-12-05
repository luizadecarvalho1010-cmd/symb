import { relatedQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { isUuid, json, readQuery, route } from "@/lib/http";
import { relatedItems } from "@/server/embeddings";

/** Ideias relacionadas: itens de sentido parecido, de outras fontes. */
export const GET = route<{ id: string }>(async ({ request, auth, params }) => {
  if (!isUuid(params.id)) throw notFound();
  const { limit } = readQuery(request, relatedQuerySchema);
  return json(await relatedItems(getSql(), auth.userId, params.id, limit));
});
