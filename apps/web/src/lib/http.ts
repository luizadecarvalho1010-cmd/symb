import { ZodError, type ZodType } from "zod";
import type { ApiError } from "@symb/shared";
import { authenticate, type AuthContext } from "./auth";
import { HttpError, badRequest } from "./errors";

type RouteParams = Record<string, string | string[]>;
type Handler<P extends RouteParams> = (ctx: {
  request: Request;
  auth: AuthContext;
  params: P;
}) => Promise<Response> | Response;

/**
 * Envolve um Route Handler: autentica, entrega os params e converte erros em JSON.
 */
export function route<P extends RouteParams = RouteParams>(
  handler: Handler<P>,
  opts: { sessionOnly?: boolean } = {},
) {
  return async (request: Request, context: { params?: Promise<P> } = {}): Promise<Response> => {
    try {
      const auth = await authenticate(request, opts);
      const params = ((await context.params) ?? {}) as P;
      return await handler({ request, auth, params });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export async function readJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw badRequest("Corpo da requisição não é JSON válido");
  }
  return schema.parse(body);
}

export function readQuery<T>(request: Request, schema: ZodType<T>): T {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  return schema.parse(params);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return Response.json(errorBody(err.code, err.message, err.details), { status: err.status });
  }
  if (err instanceof ZodError) {
    return Response.json(errorBody("validation_error", "Dados inválidos", err.issues), { status: 400 });
  }
  const pgCode = (err as { code?: string } | null)?.code;
  if (pgCode === "23505") {
    return Response.json(errorBody("conflict", "Já existe um registro com esse nome"), { status: 409 });
  }
  console.error(err);
  return Response.json(errorBody("internal_error", "Erro interno"), { status: 500 });
}

function errorBody(code: string, message: string, details?: unknown): ApiError {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}
