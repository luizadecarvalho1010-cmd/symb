import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EmbeddingSettings } from "@/components/settings/embedding-settings";
import { TokenManager } from "@/components/settings/token-manager";
import { getSql } from "@/lib/db";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { embeddingStatus } from "@/server/embeddings";
import { listTokens } from "@/server/tokens";

export const metadata: Metadata = { title: "Configurações" };

export default async function SettingsPage() {
  const user = await requireUser();
  const sql = getSql();
  const [tokens, embeddings, [stats]] = await Promise.all([
    listTokens(sql, user.id),
    embeddingStatus(sql, user.id),
    sql<{ items: number; collections: number; tags: number }[]>`
      select (select count(*)::int from public.items where user_id = ${user.id}) as items,
             (select count(*)::int from public.collections where user_id = ${user.id}) as collections,
             (select count(*)::int from public.tags where user_id = ${user.id}) as tags`,
  ]);

  return (
    <div className="mx-auto max-w-2xl space-y-12">
      <h1 className="font-serif text-[2rem] tracking-tight">Configurações</h1>

      <Section
        title="Extensão do navegador"
        description="A extensão salva páginas, trechos e imagens usando um token pessoal. Crie um, cole nas opções da extensão e pronto. Um token por navegador facilita revogar só um."
      >
        <TokenManager tokens={tokens} />
      </Section>

      <Section
        title="Ideias relacionadas"
        description="Cada item vira uma representação do seu sentido, usada para mostrar ideias relacionadas, embaralhar a partir de um item e buscar por sentido. Itens novos ou editados entram na fila sozinhos."
      >
        <EmbeddingSettings initial={embeddings} />
      </Section>

      <Section
        title="Exportar tudo"
        description="Seus dados são seus. O JSON tem tudo (inclusive o texto completo dos artigos). O Markdown é um .zip com um arquivo por item e por coleção, pronto para o Obsidian ou qualquer editor."
      >
        {stats && (
          <p className="text-[13.5px] text-muted">
            {plural(stats.items, "item", "itens")} · {plural(stats.collections, "coleção", "coleções")} ·{" "}
            {plural(stats.tags, "tag", "tags")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <a href="/api/export?format=json" download className="rounded-lg border border-line bg-surface px-3.5 py-2 text-[14px] hover:shadow-card">
            Baixar JSON
          </a>
          <a href="/api/export?format=markdown" download className="rounded-lg border border-line bg-surface px-3.5 py-2 text-[14px] hover:shadow-card">
            Baixar Markdown (.zip)
          </a>
        </div>
      </Section>

      <Section title="Conta">
        <p className="text-[14px]">
          Você entrou como <span className="text-ink-soft">{user.email}</span>.
        </p>
        <form action="/auth/signout" method="post">
          <button className="text-[14px] text-muted underline-offset-4 hover:text-ink hover:underline">Sair</button>
        </form>
      </Section>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-serif text-[1.35rem]">{title}</h2>
        {description && <p className="max-w-xl text-[14px] text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}
