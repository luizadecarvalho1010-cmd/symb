import { tokenCreateSchema } from "@symb/shared";
import { getSql } from "@/lib/db";
import { json, readJson, route } from "@/lib/http";
import { createToken, listTokens } from "@/server/tokens";

// Tokens só podem ser geridos com login no app (um token não cria outro).
export const GET = route(async ({ auth }) => json({ tokens: await listTokens(getSql(), auth.userId) }), {
  sessionOnly: true,
});

export const POST = route(
  async ({ request, auth }) => {
    const { name } = await readJson(request, tokenCreateSchema);
    return json(await createToken(getSql(), auth.userId, name), 201);
  },
  { sessionOnly: true },
);
