"use client";

import { useEffect, useRef, useState } from "react";
import { SaveIndicator, useItemPatch } from "./use-item-patch";

/** Nota do item: salva sozinha ao parar de digitar e ao sair do campo. */
export function NoteEditor({ id, note }: { id: string; note: string | null }) {
  const [value, setValue] = useState(note ?? "");
  const saved = useRef(note ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { patch, state, error } = useItemPatch(id);

  // Fechando a aba com edição pendente: salva antes de sair.
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    const flush = () => {
      if (latest.current !== saved.current) save(latest.current);
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  });

  const save = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (text === saved.current) return;
    saved.current = text;
    patch({ note: text });
  };

  return (
    <div className="rounded-xl bg-note p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">Sua nota</span>
        <SaveIndicator state={state} error={error} />
      </div>
      <textarea
        value={value}
        onChange={(e) => {
          const text = e.target.value;
          setValue(text);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => save(text), 1200);
        }}
        onBlur={() => save(value)}
        placeholder="Por que isto importa? Com o que se conecta?"
        aria-label="Sua nota"
        className="field-sizing-content min-h-24 w-full resize-none bg-transparent font-serif text-[1.08rem] leading-relaxed outline-none placeholder:text-muted/80"
      />
    </div>
  );
}
