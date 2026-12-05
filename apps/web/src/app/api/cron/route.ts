import { timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import { errorResponse, json } from "@/lib/http";
import { unauthorized } from "@/lib/errors";
import { processPendingOnServer } from "@/server/embeddings";
import { copyPendingMedia } from "@/server/media";

export const maxDuration = 60;

/**
 * Tarefas agendadas (Vercel Cron, ver vercel.json): tenta de novo as imagens que falharam e,
 * com o provedor OpenAI, indexa o que está pendente. Protegido por CRON_SECRET.
 */
export async function GET(request: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
      throw unauthorized("CRON_SECRET inválido");
    }
    const sql = getSql();
    const media = await copyPendingMedia(sql, { limit: 100 });
    const embeddings = await processPendingOnServer(sql, { maxItems: 500 });
    return json({ media, embeddings });
  } catch (err) {
    return errorResponse(err);
  }
}
