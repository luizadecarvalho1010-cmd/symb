"use client";

import type { ApiError } from "@symb/shared";

/** fetch para a própria API (usa os cookies de login). Lança Error com a mensagem do servidor. */
export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = init.method ?? "GET";
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body,
    signal: init.signal,
    credentials: "same-origin",
    // Alterações sobrevivem a fechar/recarregar a página logo depois de editar.
    // (O navegador limita keepalive a ~64 KB por requisição.)
    keepalive: method !== "GET" && (body?.length ?? 0) < 60_000,
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as T | ApiError | null;
  if (!res.ok) {
    if (res.status === 401) window.location.href = "/login";
    const message = (data as ApiError | null)?.error?.message ?? `Erro ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}
