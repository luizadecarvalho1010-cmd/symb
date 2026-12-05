"use client";

import type { TagRef } from "@symb/shared";
import { useId, useState } from "react";
import { SaveIndicator, useItemPatch } from "./use-item-patch";

export function TagEditor({ id, tags, allTags }: { id: string; tags: TagRef[]; allTags: string[] }) {
  const [current, setCurrent] = useState(tags.map((t) => t.name));
  const [draft, setDraft] = useState("");
  const { patch, state, error } = useItemPatch(id);
  const listId = useId();

  const commit = (next: string[]) => {
    setCurrent(next);
    patch({ tags: next });
  };
  const add = () => {
    const names = draft.split(",").map((t) => t.trim()).filter(Boolean);
    setDraft("");
    const fresh = names.filter((n) => !current.some((c) => c.toLowerCase() === n.toLowerCase()));
    if (fresh.length) commit([...current, ...fresh]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">Tags</h3>
        <SaveIndicator state={state} error={error} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {current.map((name) => (
          <span key={name} className="inline-flex items-center gap-1 rounded-full bg-sunken py-0.5 pl-2.5 pr-1 text-[13px]">
            {name}
            <button
              onClick={() => commit(current.filter((n) => n !== name))}
              className="grid size-4 place-items-center rounded-full text-muted hover:bg-line hover:text-ink"
              aria-label={`Remover tag ${name}`}
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={draft}
          list={listId}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !draft && current.length) {
              commit(current.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add()}
          placeholder={current.length ? "+ tag" : "Adicionar tag"}
          aria-label="Adicionar tag"
          className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-[13px] outline-none placeholder:text-muted"
        />
        <datalist id={listId}>
          {allTags
            .filter((t) => !current.includes(t))
            .map((t) => (
              <option key={t} value={t} />
            ))}
        </datalist>
      </div>
    </div>
  );
}
