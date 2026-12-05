"use client";

import type { Collection } from "@symb/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";

export function NewCollectionForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        setError(null);
        try {
          const c = await api<Collection>("/api/collections", { method: "POST", body: { name } });
          router.push(`/collections/${c.id}`);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Erro");
          setBusy(false);
        }
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Nova coleção"
        aria-label="Nome da nova coleção"
        className="w-64 rounded-lg border border-line bg-surface px-3 py-2 text-[14px] outline-none placeholder:text-muted focus:border-accent"
      />
      <button
        disabled={busy || !name.trim()}
        className="rounded-lg bg-ink px-3.5 py-2 text-[14px] font-medium text-paper disabled:opacity-40"
      >
        Criar
      </button>
      {error && <p className="w-full text-sm text-danger">{error}</p>}
    </form>
  );
}
