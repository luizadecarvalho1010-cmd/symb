"use client";

import type { ApiToken } from "@symb/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";

export function TokenManager({ tokens }: { tokens: ApiToken[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ token: string }>("/api/tokens", {
        method: "POST",
        body: { name: name.trim() || "Extensão do navegador" },
      });
      setCreated(res.token);
      setCopied(false);
      setName("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro");
    }
  };

  const active = tokens.filter((t) => !t.revokedAt);
  const revoked = tokens.filter((t) => t.revokedAt);

  return (
    <div className="space-y-4">
      {created && (
        <div className="space-y-2 rounded-xl border border-accent/40 bg-accent-soft p-4" role="status">
          <p className="text-[13.5px] text-accent">Copie agora: este token não será mostrado de novo.</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-surface px-3 py-2 font-mono text-[13px]" data-testid="new-token">
              {created}
            </code>
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(created);
                setCopied(true);
              }}
              className="rounded-md bg-ink px-3 py-2 text-[13px] text-paper"
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>
        </div>
      )}

      <form onSubmit={create} className="flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome (ex.: Chrome do notebook)"
          aria-label="Nome do token"
          className="w-72 rounded-lg border border-line bg-surface px-3 py-2 text-[14px] outline-none placeholder:text-muted focus:border-accent"
        />
        <button className="rounded-lg bg-ink px-3.5 py-2 text-[14px] font-medium text-paper">Criar token</button>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}

      {active.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {active.map((t) => (
            <li key={t.id} className="flex items-center gap-4 px-4 py-3 text-[14px]">
              <div className="min-w-0 flex-1">
                <p className="truncate">{t.name}</p>
                <p className="text-[12.5px] text-muted">
                  <code>{t.tokenPrefix}…</code> · criado em {formatDate(t.createdAt)}
                  {t.lastUsedAt ? ` · usado em ${formatDate(t.lastUsedAt)}` : " · nunca usado"}
                </p>
              </div>
              <button
                onClick={async () => {
                  if (!confirm(`Revogar "${t.name}"? Quem usa este token perde o acesso na hora.`)) return;
                  await api(`/api/tokens/${t.id}`, { method: "DELETE" });
                  router.refresh();
                }}
                className="text-[13px] text-muted hover:text-danger"
              >
                Revogar
              </button>
            </li>
          ))}
        </ul>
      )}
      {revoked.length > 0 && (
        <p className="text-[12.5px] text-muted">
          {revoked.length} token{revoked.length > 1 ? "s" : ""} revogado{revoked.length > 1 ? "s" : ""}.
        </p>
      )}
    </div>
  );
}
