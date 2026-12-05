import { createHash, randomBytes } from "node:crypto";

/** Prefixo fácil de reconhecer (e de procurar em vazamentos). */
export const TOKEN_PREFIX = "symb_";

export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Parte do token mostrada na UI para você saber qual é qual. */
export function displayPrefix(token: string): string {
  return token.slice(0, TOKEN_PREFIX.length + 6);
}
