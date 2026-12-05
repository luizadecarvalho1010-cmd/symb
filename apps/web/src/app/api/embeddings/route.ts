import { embeddingsSaveSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readJson, route } from "@/lib/http";
import { embeddingStatus, saveEmbeddings } from "@/server/embeddings";

/** Provedor, modelo e quanto da biblioteca já está indexado. */
export const GET = route(async ({ auth }) => json(await embeddingStatus(getSql(), auth.userId)));

/** O navegador entrega os vetores que calculou (provedor local). */
export const POST = route(async ({ request, auth }) => {
  const body = await readJson(request, embeddingsSaveSchema);
  return json(await saveEmbeddings(getSql(), auth.userId, body));
});
