import { getSql } from "@/lib/db";
import { json, route } from "@/lib/http";
import { copyPendingMedia } from "@/server/media";

/** Copia imagens que ficaram pendentes (falha anterior, item antigo). Só as suas. */
export const POST = route(async ({ auth }) => json(await copyPendingMedia(getSql(), { userId: auth.userId })));
