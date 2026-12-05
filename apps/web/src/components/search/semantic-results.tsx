"use client";

import type { EmbeddingStatus, SearchPage } from "@symb/shared";
import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { embed, embedderState, onEmbedderState, type EmbedderState } from "@/lib/embedder/client";
import { plural } from "@/lib/format";
import { Masonry } from "../masonry";

/**
 * Resultados por sentido: acha itens que falam da mesma ideia, mesmo com outras palavras.
 * Com o provedor local, o vetor da consulta é calculado aqui no navegador.
 */
export function SemanticResults({
  q,
  filters,
  status,
}: {
  q: string;
  filters: { type?: string; tag?: string; collection?: string };
  status: EmbeddingStatus;
}) {
  const [page, setPage] = useState<SearchPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<EmbedderState>(embedderState());

  useEffect(() => onEmbedderState(setModel), []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      try {
        const body: Record<string, unknown> = { ...filters, limit: 60 };
        if (status.runsIn === "browser") {
          const [vector] = await embed(status, [q], "query");
          body.embedding = vector;
        } else {
          body.q = q;
        }
        const result = await api<SearchPage>("/api/search/semantic", { method: "POST", body });
        if (!cancelled) setPage(result);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [q, filters.type, filters.tag, filters.collection, status]);

  const notIndexed = status.counts.pending;
  return (
    <div className="space-y-4">
      {notIndexed > 0 && (
        <p className="text-[13px] text-muted">
          {notIndexed === 1
            ? "1 item ainda não foi indexado e fica de fora por enquanto."
            : `${plural(notIndexed, "item", "itens")} ainda não foram indexados e ficam de fora por enquanto.`}
        </p>
      )}
      {error ? (
        <p className="py-24 text-center text-sm text-danger">Não foi possível buscar por sentido: {error}</p>
      ) : !page ? (
        <p className="py-24 text-center font-serif text-lg italic text-muted" role="status">
          {model.phase === "downloading"
            ? `Baixando o modelo de ideias${model.total ? ` · ${Math.round((model.loaded / model.total) * 100)}%` : "…"} (só na primeira vez)`
            : "Procurando ideias parecidas…"}
        </p>
      ) : page.items.length === 0 ? (
        <p className="py-24 text-center font-serif text-lg italic text-muted">Nada indexado ainda.</p>
      ) : (
        <div data-testid="semantic-results">
          <Masonry items={page.items} />
        </div>
      )}
    </div>
  );
}
