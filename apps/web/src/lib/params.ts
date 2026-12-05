import { isUuid } from "./http";
import { notFound } from "./errors";

/** Valida um id de rota; um id malformado é tratado como "não encontrado". */
export function idParam(id: string | undefined, what?: string): string {
  if (!id || !isUuid(id)) throw notFound(what);
  return id;
}
