import { z } from "zod";
import { getSql } from "@/lib/db";
import { json, readQuery, route } from "@/lib/http";
import { lookupByUrl } from "@/server/items";

const querySchema = z.object({ url: z.string().min(1).max(8192) });

export const GET = route(async ({ request, auth }) => {
  const { url } = readQuery(request, querySchema);
  return json(await lookupByUrl(getSql(), auth.userId, url));
});
