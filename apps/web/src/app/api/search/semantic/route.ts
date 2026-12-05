import { semanticSearchSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { json, readJson, route } from "@/lib/http";
import { embeddingConfig, openaiEmbed, semanticSearch } from "@/server/embeddings";

/**
 * Busca por sentido. POST porque o vetor (384 números) não cabe bem numa URL.
 * Provedor local: o navegador calcula o vetor da consulta e manda em `embedding`.
 * Provedor OpenAI: basta mandar `q`; o servidor calcula.
 */
export const POST = route(async ({ request, auth }) => {
  const body = await readJson(request, semanticSearchSchema);
  let embedding = body.embedding;
  if (!embedding) {
    if (embeddingConfig().provider !== "openai") {
      throw badRequest("Com o provedor local, o navegador precisa mandar o vetor da consulta (embedding)");
    }
    [embedding] = await openaiEmbed([body.q!]);
  }
  return json(await semanticSearch(getSql(), auth.userId, { ...body, embedding: embedding! }));
});
