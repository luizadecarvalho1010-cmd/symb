import type { Settings } from "./settings";

export class ApiError extends Error {
  /** 0 = sem rede / servidor fora do ar. */
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export async function apiRequest<T>(
  settings: Settings,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${settings.appUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${settings.token}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "Sem conexão com o symb");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as T & { error?: { message?: string } };
  if (!res.ok) {
    const message =
      res.status === 401
        ? "Token inválido ou revogado. Confira as opções da extensão."
        : (data?.error?.message ?? `Erro ${res.status}`);
    throw new ApiError(res.status, message);
  }
  return data;
}
