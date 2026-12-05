import { getSql } from "@/lib/db";
import { json, route } from "@/lib/http";
import { processPendingOnServer } from "@/server/embeddings";

/** Provedor OpenAI: indexa agora o que está pendente (só os seus itens). */
export const POST = route(async ({ auth }) => json(await processPendingOnServer(getSql(), { userId: auth.userId })));
