export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Item") => new HttpError(404, "not_found", `${what} não encontrado`);
export const unauthorized = (message = "Não autenticado") => new HttpError(401, "unauthorized", message);
export const forbidden = (message = "Acesso negado") => new HttpError(403, "forbidden", message);
export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, "bad_request", message, details);
export const conflict = (message: string) => new HttpError(409, "conflict", message);
