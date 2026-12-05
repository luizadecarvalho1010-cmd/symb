"use client";

import type { ItemSummary } from "@symb/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { Masonry } from "../masonry";

/**
 * Alguns itens ao acaso, lado a lado, para provocar conexões. Espaço embaralha de novo.
 * "A partir de um item": o sorteio é entre as ideias mais próximas dele.
 */
export function ShuffleView({
  initial,
  origin,
}: {
  initial: ItemSummary[];
  origin?: { id: string; title: string; pending: boolean };
}) {
  const [items, setItems] = useState(initial);
  const [loading, setLoading] = useState(false);

  const shuffle = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ items: ItemSummary[] }>(`/api/shuffle?n=6${origin ? `&from=${origin.id}` : ""}`);
      setItems(data.items);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setLoading(false);
    }
  }, [origin]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement).closest("input, textarea, button, a")) return;
      e.preventDefault();
      shuffle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shuffle]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-serif text-[2rem] tracking-tight">Shuffle</h1>
          {origin ? (
            <p className="flex flex-wrap items-center gap-x-2 text-[14px] text-muted">
              Ideias próximas de
              <Link href={`/items/${origin.id}`} className="font-serif text-[1.05rem] italic text-ink underline-offset-4 hover:underline">
                {origin.title}
              </Link>
              <Link href="/shuffle" className="rounded-full px-2 text-[13px] hover:bg-sunken hover:text-ink" title="Voltar ao shuffle de tudo">
                × tudo
              </Link>
            </p>
          ) : (
            <p className="font-serif text-[1.05rem] italic text-muted">O que estas coisas têm em comum?</p>
          )}
        </div>
        <button
          onClick={shuffle}
          disabled={loading}
          className="rounded-full bg-ink px-4 py-2 text-[14px] font-medium text-paper transition hover:opacity-90 disabled:opacity-50"
        >
          Embaralhar <span className="ml-1 text-paper/60">espaço</span>
        </button>
      </div>
      {origin && items.length === 0 ? (
        <p className="py-24 text-center font-serif text-lg italic text-muted">
          {origin.pending ? "Este item ainda está sendo indexado. Volte em alguns segundos." : "Nada parecido ainda."}
        </p>
      ) : (
        <div className={`mx-auto max-w-[1100px] transition-opacity duration-300 ${loading ? "opacity-40" : ""}`}>
          <Masonry items={items} maxColumns={3} />
        </div>
      )}
    </div>
  );
}
