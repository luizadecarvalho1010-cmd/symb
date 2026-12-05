"use client";

import type { Collection } from "@symb/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { plural } from "@/lib/format";

export function CollectionHeader({ collection }: { collection: Collection }) {
  const router = useRouter();
  const [name, setName] = useState(collection.name);
  const [description, setDescription] = useState(collection.description ?? "");
  const [error, setError] = useState<string | null>(null);

  const save = async (patch: { name?: string; description?: string }) => {
    setError(null);
    try {
      await api(`/api/collections/${collection.id}`, { method: "PATCH", body: patch });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
      setName(collection.name);
    }
  };

  return (
    <header className="space-y-2">
      <p className="text-[13px] text-muted">Coleção · {plural(collection.itemCount, "item", "itens")}</p>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name !== collection.name && save({ name: name.trim() })}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        aria-label="Nome da coleção"
        className="w-full bg-transparent font-serif text-[2.2rem] leading-tight tracking-tight outline-none"
      />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onBlur={() => description !== (collection.description ?? "") && save({ description })}
        placeholder="Uma descrição, se quiser…"
        aria-label="Descrição da coleção"
        className="field-sizing-content w-full max-w-2xl resize-none bg-transparent font-serif text-[1.08rem] italic text-ink-soft outline-none placeholder:text-muted/70"
      />
      <div className="flex items-center gap-4 text-[13px]">
        {error && <span className="text-danger">{error}</span>}
        <button
          onClick={async () => {
            if (!confirm(`Apagar a coleção "${collection.name}"? Os itens continuam na biblioteca.`)) return;
            await api(`/api/collections/${collection.id}`, { method: "DELETE" });
            router.push("/collections");
            router.refresh();
          }}
          className="text-muted hover:text-danger"
        >
          Apagar coleção
        </button>
      </div>
    </header>
  );
}
