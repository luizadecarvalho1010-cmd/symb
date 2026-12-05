"use client";

import type { EmbeddingStatus, PendingEmbedding } from "@symb/shared";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { embed, onEmbedderState, type EmbedderState } from "@/lib/embedder/client";

/**
 * Indexador em segundo plano (provedor local): enquanto o app está aberto, calcula os vetores
 * dos itens novos ou alterados neste navegador e manda para o servidor. Discreto: só aparece
 * um aviso no canto enquanto trabalha.
 */

const BATCH = 8;
const RECHECK_MS = 20_000;
export const INDEXING_KEY = "symb:indexing"; // "off" desliga neste navegador
export const REINDEX_EVENT = "symb:reindex";

type Progress =
  | { phase: "idle" }
  | { phase: "downloading"; percent: number | null }
  | { phase: "indexing"; done: number; total: number }
  | { phase: "error"; message: string };

export function indexingEnabled(): boolean {
  if (typeof window === "undefined") return false;
  const pref = localStorage.getItem(INDEXING_KEY);
  if (pref) return pref !== "off";
  // Sem preferência: não baixa o modelo (~120 MB) em conexão marcada como "economia de dados".
  return !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

export function EmbeddingSync() {
  const pathname = usePathname();
  const [progress, setProgress] = useState<Progress>({ phase: "idle" });
  const [hidden, setHidden] = useState(false);
  const running = useRef(false);
  const lastCheck = useRef(0);

  useEffect(
    () =>
      onEmbedderState((s: EmbedderState) => {
        if (s.phase === "downloading") {
          setProgress({ phase: "downloading", percent: s.total ? Math.round((s.loaded / s.total) * 100) : null });
        }
      }),
    [],
  );

  async function run(force = false) {
    if (running.current || !indexingEnabled()) return;
    if (!force && Date.now() - lastCheck.current < RECHECK_MS) return;
    running.current = true;
    lastCheck.current = Date.now();
    try {
      const status = await api<EmbeddingStatus>("/api/embeddings");
      if (status.runsIn !== "browser" || !status.hubModel || status.counts.pending === 0) return;
      const total = status.counts.pending;
      let done = 0;
      setProgress({ phase: "indexing", done, total });
      for (;;) {
        const { model, items } = await api<{ model: string; items: PendingEmbedding[] }>(
          `/api/embeddings/pending?limit=${BATCH}`,
        );
        if (!items.length || model !== status.model) break;
        const vectors = await embed(status, items.map((i) => i.text), "passage");
        await api("/api/embeddings", {
          method: "POST",
          body: { model, items: items.map((item, i) => ({ id: item.id, updatedAt: item.updatedAt, embedding: vectors[i] })) },
        });
        done += items.length;
        setProgress({ phase: "indexing", done: Math.min(done, total), total: Math.max(total, done) });
      }
      setProgress({ phase: "idle" });
      window.dispatchEvent(new Event("symb:indexed"));
    } catch (err) {
      setProgress({ phase: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      running.current = false;
    }
  }

  // Ao abrir o app e a cada navegação (no máximo a cada 20 s), confere se há o que indexar.
  useEffect(() => {
    const timer = setTimeout(() => void run(), 1500);
    return () => clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    const onReindex = () => {
      setHidden(false);
      void run(true);
    };
    window.addEventListener(REINDEX_EVENT, onReindex);
    return () => window.removeEventListener(REINDEX_EVENT, onReindex);
  }, []);

  if (progress.phase === "idle" || hidden) return null;
  const text =
    progress.phase === "downloading"
      ? `Baixando o modelo de ideias${progress.percent !== null ? ` · ${progress.percent}%` : "…"}`
      : progress.phase === "indexing"
        ? `Indexando ideias · ${progress.done} de ${progress.total}`
        : `Não foi possível indexar: ${progress.message}`;

  return (
    <div
      role="status"
      data-testid="embedding-sync"
      className={`fixed bottom-4 left-4 z-30 flex max-w-[min(420px,calc(100vw-2rem))] items-center gap-2 rounded-full border border-line bg-surface/95 py-1.5 pl-3 pr-1.5 text-[12.5px] shadow-card backdrop-blur ${
        progress.phase === "error" ? "text-danger" : "text-muted"
      }`}
    >
      {progress.phase !== "error" && <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" aria-hidden />}
      <span className="truncate">{text}</span>
      {progress.phase === "error" && (
        <button className="shrink-0 rounded-full px-2 py-0.5 text-ink hover:bg-sunken" onClick={() => void run(true)}>
          Tentar de novo
        </button>
      )}
      <button
        className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-sunken hover:text-ink"
        aria-label="Esconder"
        title="Esconder (continua em segundo plano)"
        onClick={() => setHidden(true)}
      >
        ×
      </button>
    </div>
  );
}
