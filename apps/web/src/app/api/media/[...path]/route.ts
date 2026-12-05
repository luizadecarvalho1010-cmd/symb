import { notFound as notFoundError } from "@/lib/errors";
import { route } from "@/lib/http";
import { readImage } from "@/server/media";

/**
 * Serve as cópias das imagens. Só o dono vê (sessão ou token), e cada usuário só
 * lê a própria pasta. O nome do arquivo é o hash do conteúdo, então o cache pode ser eterno.
 */
export const GET = route<{ path: string[] }>(async ({ auth, params }) => {
  const path = (params.path ?? []).join("/");
  if (!path.startsWith(`${auth.userId}/`) || path.includes("..")) throw notFoundError("Imagem");
  const image = await readImage(path);
  if (!image) throw notFoundError("Imagem");
  return new Response(image.bytes, {
    headers: {
      "content-type": image.contentType,
      "cache-control": "private, max-age=31536000, immutable",
      etag: `"${path.split("/").pop()}"`,
      // SVG pode conter script: sandbox impede que rode, mesmo aberto direto.
      "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
});
