"use client";

import type { ItemSummary, Page } from "@symb/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { Masonry } from "./masonry";

/**
 * Grid com scroll infinito. A primeira página vem renderizada do servidor;
 * as seguintes são buscadas quando o fim da lista aparece na tela.
 */
export function LibraryGrid({
  initial,
  query,
  endpoint = "/api/items",
}: {
  initial: Page<ItemSummary>;
  query: string;
  /** /api/items (mais novos primeiro) ou /api/search (por relevância) */
  endpoint?: string;
}) {
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  // Nova renderização do servidor (filtro trocado, item criado): recomeça.
  useEffect(() => {
    setItems(initial.items);
    setCursor(initial.nextCursor);
    setError(null);
  }, [initial]);

  const loadMore = useCallback(async () => {
    if (!cursor || loading) return;
    setLoading(true);
    setError(null);
    try {
      const sep = query ? "&" : "";
      const page = await api<Page<ItemSummary>>(`${endpoint}?${query}${sep}cursor=${encodeURIComponent(cursor)}`);
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...page.items.filter((i) => !seen.has(i.id))];
      });
      setCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar");
    } finally {
      setLoading(false);
    }
  }, [cursor, loading, query, endpoint]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && loadMore(), {
      rootMargin: "1200px 0px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [cursor, loadMore]);

  return (
    <>
      <Masonry items={items} />
      <div ref={sentinel} className="flex h-24 items-center justify-center text-sm text-muted">
        {loading && "Carregando…"}
        {error && (
          <button onClick={loadMore} className="underline underline-offset-4">
            {error}. Tentar de novo
          </button>
        )}
        {!cursor && items.length > 12 && <span className="font-serif italic">fim. por enquanto.</span>}
      </div>
    </>
  );
}
