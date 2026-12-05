"use client";

import { useState } from "react";
import { SaveIndicator, useItemPatch } from "./use-item-patch";

export function TitleEditor({ id, title, placeholder }: { id: string; title: string | null; placeholder: string }) {
  const [value, setValue] = useState(title ?? "");
  const { patch, state, error } = useItemPatch(id);

  const save = () => {
    if (value.trim() !== (title ?? "")) patch({ title: value.trim() });
  };

  return (
    <div className="space-y-1">
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        rows={1}
        placeholder={placeholder}
        aria-label="Título"
        className="field-sizing-content w-full resize-none bg-transparent font-serif text-[2rem] leading-tight tracking-tight outline-none placeholder:text-muted/70 sm:text-[2.4rem]"
      />
      <SaveIndicator state={state} error={error} />
    </div>
  );
}
