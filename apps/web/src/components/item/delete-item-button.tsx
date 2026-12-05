"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";

export function DeleteItemButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      onClick={async () => {
        if (!confirm("Apagar este item? Não dá para desfazer.")) return;
        setBusy(true);
        try {
          await api(`/api/items/${id}`, { method: "DELETE" });
          router.push("/");
          router.refresh();
        } catch (err) {
          alert(err instanceof Error ? err.message : "Erro ao apagar");
          setBusy(false);
        }
      }}
      className="text-[13px] text-muted transition hover:text-danger disabled:opacity-50"
    >
      {busy ? "Apagando…" : "Apagar item"}
    </button>
  );
}
