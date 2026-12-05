import { embeddingsPendingQuerySchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readQuery, route } from "@/lib/http";
import { embeddingConfig, pendingEmbeddings } from "@/server/embeddings";

/** Próximos itens a indexar, com o texto de cada um. */
export const GET = route(async ({ request, auth }) => {
  const { limit } = readQuery(request, embeddingsPendingQuerySchema);
  const { model } = embeddingConfig();
  return json({ model, items: await pendingEmbeddings(getSql(), auth.userId, limit) });
});
