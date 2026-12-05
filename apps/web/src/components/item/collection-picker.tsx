"use client";

import type { Collection, CollectionRef } from "@symb/shared";
import { useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { SaveIndicator, useItemPatch } from "./use-item-patch";

export function CollectionPicker({
  id,
  selected,
  collections,
}: {
  id: string;
  selected: CollectionRef[];
  collections: Pick<Collection, "id" | "name">[];
}) {
  const [ids, setIds] = useState(selected.map((c) => c.id));
  const [all, setAll] = useState(collections);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const { patch, state, error } = useItemPatch(id);
  const busy = useRef(false); // Enter e blur disparam juntos: cria uma vez só


  const toggle = (cid: string) => {
    const next = ids.includes(cid) ? ids.filter((x) => x !== cid) : [...ids, cid];
    setIds(next);
    patch({ collectionIds: next });
  };

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setCreating(false);
    if (busy.current) return;
    busy.current = true;
    try {
      const c = await api<Collection>("/api/collections", { method: "POST", body: { name: trimmed } });
      setAll((prev) => (prev.some((x) => x.id === c.id) ? prev : [c, ...prev]));
      setName("");
      setCreating(false);
      const next = [...ids, c.id];
      setIds(next);
      patch({ collectionIds: next });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Erro ao criar coleção");
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">Coleções</h3>
        <SaveIndicator state={state} error={error} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {all.map((c) => {
          const on = ids.includes(c.id);
          return (
            <button
              key={c.id}
              onClick={() => toggle(c.id)}
              aria-pressed={on}
              className={`rounded-full border px-2.5 py-0.5 text-[13px] transition ${
                on ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-ink"
              }`}
            >
              {on ? "✓ " : ""}
              {c.name}
            </button>
          );
        })}
        {creating ? (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
              if (e.key === "Escape") setCreating(false);
            }}
            onBlur={create}
            placeholder="Nome da coleção"
            className="rounded-full border border-accent bg-transparent px-2.5 py-0.5 text-[13px] outline-none"
          />
        ) : (
          <button
            onClick={() => setCreating(true)}
            className="rounded-full border border-dashed border-line px-2.5 py-0.5 text-[13px] text-muted hover:text-ink"
          >
            + Nova coleção
          </button>
        )}
      </div>
    </div>
  );
}
