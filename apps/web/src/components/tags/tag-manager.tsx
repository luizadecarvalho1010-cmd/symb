"use client";

import type { Tag } from "@symb/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";

export function TagManager({ tags }: { tags: Tag[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro");
    }
  };

  const rename = (tag: Tag) =>
    run(async () => {
      setEditing(null);
      if (draft.trim() && draft.trim() !== tag.name) {
        await api(`/api/tags/${tag.id}`, { method: "PATCH", body: { name: draft.trim() } });
      }
    });

  const merge = (targetId: string) =>
    run(async () => {
      await api("/api/tags/merge", {
        method: "POST",
        body: { sourceIds: selected.filter((id) => id !== targetId), targetId },
      });
      setSelected([]);
    });

  const visible = tags.filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()));
  const selectedTags = tags.filter((t) => selected.includes(t.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filtrar tags"
          aria-label="Filtrar tags"
          className="w-56 rounded-lg border border-line bg-surface px-3 py-2 text-[14px] outline-none placeholder:text-muted focus:border-accent"
        />
        {selected.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft px-3 py-1.5 text-[13px] text-accent">
            Juntar {selected.length} tags em:
            {selectedTags.map((t) => (
              <button key={t.id} onClick={() => merge(t.id)} className="rounded-full bg-surface px-2.5 py-0.5 text-ink hover:shadow-card">
                {t.name}
              </button>
            ))}
            <button onClick={() => setSelected([])} className="text-muted hover:text-ink">
              cancelar
            </button>
          </div>
        )}
        {selected.length === 1 && <span className="text-[13px] text-muted">Selecione outra tag para juntar.</span>}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}

      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {visible.map((tag) => (
          <li key={tag.id} className="group flex items-center gap-3 px-4 py-2.5">
            <input
              type="checkbox"
              checked={selected.includes(tag.id)}
              onChange={(e) =>
                setSelected((s) => (e.target.checked ? [...s, tag.id] : s.filter((id) => id !== tag.id)))
              }
              aria-label={`Selecionar ${tag.name}`}
              className="accent-[var(--accent)]"
            />
            {editing === tag.id ? (
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => rename(tag)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setEditing(null);
                }}
                className="flex-1 bg-transparent text-[14.5px] outline-none"
              />
            ) : (
              <Link href={`/?tag=${tag.id}`} className="flex-1 truncate text-[14.5px] hover:text-accent">
                {tag.name}
              </Link>
            )}
            <span className="text-[12.5px] tabular-nums text-muted">{tag.itemCount}</span>
            <span className="flex gap-3 text-[12.5px] text-muted opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
              <button
                onClick={() => {
                  setEditing(tag.id);
                  setDraft(tag.name);
                }}
                className="hover:text-ink"
              >
                Renomear
              </button>
              <button
                onClick={() =>
                  confirm(`Apagar a tag "${tag.name}"? Os itens continuam salvos.`) &&
                  run(() => api(`/api/tags/${tag.id}`, { method: "DELETE" }))
                }
                className="hover:text-danger"
              >
                Apagar
              </button>
            </span>
          </li>
        ))}
        {visible.length === 0 && <li className="px-4 py-6 text-center text-[14px] text-muted">Nenhuma tag.</li>}
      </ul>
    </div>
  );
}
