import { getSql } from "@/lib/db";
import { json, route } from "@/lib/http";
import { resetEmbeddings } from "@/server/embeddings";

/** Coloca tudo de volta na fila de indexação. */
export const POST = route(async ({ auth }) => json(await resetEmbeddings(getSql(), auth.userId)));
