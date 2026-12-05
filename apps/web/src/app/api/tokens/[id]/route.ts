import { getSql } from "@/lib/db";
import { noContent, route } from "@/lib/http";
import { idParam } from "@/lib/params";
import { revokeToken } from "@/server/tokens";

export const DELETE = route<{ id: string }>(
  async ({ auth, params }) => {
    await revokeToken(getSql(), auth.userId, idParam(params.id, "Token"));
    return noContent();
  },
  { sessionOnly: true },
);
