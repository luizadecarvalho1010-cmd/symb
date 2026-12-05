"use client";

import type { EmbeddingStatus } from "@symb/shared";
import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { plural } from "@/lib/format";
import { INDEXING_KEY, indexingEnabled, REINDEX_EVENT } from "../embedding-sync";

/** Situação do índice de ideias e os controles deste navegador. */
export function EmbeddingSettings({ initial }: { initial: EmbeddingStatus }) {
  const [status, setStatus] = useState(initial);
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => setEnabled(indexingEnabled()), []);

  // Atualiza os números enquanto o indexador trabalha.
  useEffect(() => {
    const refresh = () => void api<EmbeddingStatus>("/api/embeddings").then(setStatus, () => {});
    const timer = setInterval(refresh, 4000);
    window.addEventListener("symb:indexed", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("symb:indexed", refresh);
    };
  }, []);

  const { done, pending, error, total } = status.counts;
  const browser = status.runsIn === "browser";

  return (
    <div className="space-y-4 text-[14px]">
      <div className="space-y-2">
        <div className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${total ? ((done + error) / total) * 100 : 100}%` }} />
        </div>
        <p className="text-[13.5px] text-muted" data-testid="embedding-counts">
          {plural(done, "item indexado", "itens indexados")}
          {pending > 0 && ` · ${plural(pending, "na fila", "na fila")}`}
          {error > 0 && ` · ${plural(error, "sem texto para indexar", "sem texto para indexar")}`}
        </p>
        <p className="text-[13px] text-muted">
          Modelo: <code className="rounded bg-sunken px-1.5 py-0.5 text-[12px]">{status.model}</code>{" "}
          {browser ? "(gratuito, roda neste navegador)" : "(OpenAI, roda no servidor)"}
        </p>
      </div>

      {browser && (
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 accent-[var(--accent)]"
            checked={enabled}
            onChange={(e) => {
              localStorage.setItem(INDEXING_KEY, e.target.checked ? "on" : "off");
              setEnabled(e.target.checked);
              if (e.target.checked) window.dispatchEvent(new Event(REINDEX_EVENT));
            }}
          />
          <span>
            Indexar neste navegador
            <span className="block text-[13px] text-muted">
              Na primeira vez baixa o modelo (~120 MB, fica em cache). Desligue em aparelhos lentos ou com pouca internet;
              outro navegador com o app aberto faz o trabalho.
            </span>
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        {browser && pending > 0 && enabled && (
          <button
            className="rounded-lg border border-line bg-surface px-3.5 py-2 hover:shadow-card"
            onClick={() => window.dispatchEvent(new Event(REINDEX_EVENT))}
          >
            Indexar agora
          </button>
        )}
        <button
          className="rounded-lg px-3.5 py-2 text-muted hover:bg-sunken hover:text-ink disabled:opacity-50"
          disabled={busy}
          onClick={async () => {
            if (!confirm("Calcular de novo as conexões de todos os itens?")) return;
            setBusy(true);
            try {
              await api("/api/embeddings/reset", { method: "POST" });
              setStatus(await api<EmbeddingStatus>("/api/embeddings"));
              if (browser) window.dispatchEvent(new Event(REINDEX_EVENT));
              else await api("/api/jobs/embeddings", { method: "POST" });
            } finally {
              setBusy(false);
            }
          }}
        >
          Indexar tudo de novo
        </button>
      </div>
    </div>
  );
}
