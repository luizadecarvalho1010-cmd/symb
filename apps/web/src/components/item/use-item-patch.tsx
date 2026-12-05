"use client";

import type { Item, ItemUpdateInput } from "@symb/shared";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";

export type SaveState = "idle" | "saving" | "saved" | "error";

export function useItemPatch(id: string) {
  const [state, setState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);

  const patch = useCallback(
    async (body: ItemUpdateInput) => {
      setState("saving");
      setError(null);
      try {
        const item = await api<Item>(`/api/items/${id}`, { method: "PATCH", body });
        setState("saved");
        return item;
      } catch (err) {
        setState("error");
        setError(err instanceof Error ? err.message : "Erro ao salvar");
        return null;
      }
    },
    [id],
  );

  // "Salvo" some sozinho depois de um tempo.
  useEffect(() => {
    if (state !== "saved") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);

  return { patch, state, error };
}

export function SaveIndicator({ state, error }: { state: SaveState; error?: string | null }) {
  if (state === "idle") return null;
  return (
    <span className={`text-xs ${state === "error" ? "text-danger" : "text-muted"}`} aria-live="polite">
      {state === "saving" ? "Salvando…" : state === "saved" ? "Salvo" : error}
    </span>
  );
}
