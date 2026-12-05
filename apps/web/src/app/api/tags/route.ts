import { getSql } from "@/lib/db";
import { json, route } from "@/lib/http";
import { listTags } from "@/server/tags";

export const GET = route(async ({ auth }) => json({ tags: await listTags(getSql(), auth.userId) }));
