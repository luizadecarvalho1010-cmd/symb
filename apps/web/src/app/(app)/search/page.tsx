import { ITEM_TYPES, parseSearch, searchQuerySchema, type ItemType } from "@symb/shared";
import type { Metadata } from "next";
import Link from "next/link";
import { LibraryGrid } from "@/components/library-grid";
import { SearchTermsProvider } from "@/components/marked";
import { SemanticResults } from "@/components/search/semantic-results";
import { getSql } from "@/lib/db";
import { plural, TYPE_LABEL_PLURAL } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { embeddingStatus } from "@/server/embeddings";
import { searchItems } from "@/server/search";

type Search = { q?: string; type?: string; tag?: string; collection?: string; modo?: string };

export async function generateMetadata({ searchParams }: { searchParams: Promise<Search> }): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `“${q}”` : "Buscar" };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  const raw = await searchParams;
  const q = (raw.q ?? "").trim();
  if (!q) return <SearchHelp />;

  const semantic = raw.modo === "sentido";
  const parsed = searchQuerySchema.safeParse({ q, type: raw.type, tag: raw.tag, collection: raw.collection });
  if (!parsed.success || (!semantic && !parseSearch(q).tsquery)) return <SearchHelp query={q} />;
  const query = parsed.data;
  const sql = getSql();

  const [page, status, [tag]] = await Promise.all([
    semantic ? null : searchItems(sql, user.id, query),
    semantic ? embeddingStatus(sql, user.id) : null,
    query.tag
      ? sql<{ name: string }[]>`select name from public.tags where id = ${query.tag} and user_id = ${user.id}`
      : Promise.resolve([] as { name: string }[]),
  ]);

  const qs = new URLSearchParams({ q });
  if (query.type) qs.set("type", query.type);
  if (query.tag) qs.set("tag", query.tag);
  if (query.collection) qs.set("collection", query.collection);
  if (semantic) qs.set("modo", "sentido");
  const href = (changes: Record<string, string | null>) => {
    const p = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(changes)) (v ? p.set(k, v) : p.delete(k));
    return `/search?${p}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex rounded-full border border-line p-0.5 text-[13px]" role="group" aria-label="Modo de busca">
          <ModeLink href={href({ modo: null })} active={!semantic} title="Palavras exatas (e começos de palavra)">
            Palavras
          </ModeLink>
          <ModeLink href={href({ modo: "sentido" })} active={semantic} title="Ideias parecidas, mesmo com outras palavras">
            Sentido
          </ModeLink>
        </div>
        <div className="flex flex-wrap gap-1.5 text-[13.5px]">
          <Chip href={href({ type: null })} active={!query.type}>
            Tudo
          </Chip>
          {ITEM_TYPES.map((t: ItemType) => (
            <Chip key={t} href={href({ type: t })} active={query.type === t}>
              {TYPE_LABEL_PLURAL[t]}
            </Chip>
          ))}
        </div>
        {tag && (
          <Link
            href={href({ tag: null })}
            className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-[13px] text-accent"
            title="Remover filtro"
          >
            # {tag.name} <span aria-hidden>×</span>
          </Link>
        )}
        <p className="ml-auto text-[13px] text-muted" role="status" data-testid="search-count">
          {!page
            ? `Mais próximos de “${q}”`
            : page.approximate
            ? `Nada exato para “${q}”. Parecidos:`
            : page.total
              ? `${plural(page.total, "resultado", "resultados")} para “${q}”`
              : ""}
        </p>
      </div>

      {!page ? (
        <SemanticResults
          q={q}
          filters={{ type: query.type, tag: query.tag, collection: query.collection }}
          status={status!}
        />
      ) : page.items.length === 0 ? (
        <div className="space-y-3 py-24 text-center">
          <p className="font-serif text-lg italic text-muted">Nada encontrado para “{q}”.</p>
          <Link href={href({ modo: "sentido" })} className="block text-sm text-accent underline underline-offset-4">
            Buscar ideias parecidas
          </Link>
          {(query.type || query.tag) && (
            <Link href={`/search?q=${encodeURIComponent(q)}`} className="text-sm text-accent underline underline-offset-4">
              Buscar em tudo
            </Link>
          )}
        </div>
      ) : (
        <SearchTermsProvider terms={page.terms}>
          <LibraryGrid initial={page} query={qs.toString()} endpoint="/api/search" />
        </SearchTermsProvider>
      )}
    </div>
  );
}

function SearchHelp({ query }: { query?: string }) {
  const examples: [string, string][] = [
    ["atenção foco", "as duas palavras, em qualquer ordem (acentos não importam)"],
    ["aten", "palavras que começam assim: atenção, atento…"],
    ["\"jardim lento\"", "a frase exata"],
    ["jardim -japonês", "sem a palavra excluída"],
    ["foco ou atenção", "qualquer uma das duas"],
  ];
  return (
    <div className="mx-auto max-w-lg space-y-6 py-16">
      <p className="font-serif text-xl text-ink">
        {query ? `Não há palavras para buscar em “${query}”.` : "Busque em tudo o que você salvou."}
      </p>
      <p className="text-[14px] leading-relaxed text-muted">
        Títulos, tags, destaques, notas, descrições e o texto completo dos artigos. Use a caixa no alto (atalho{" "}
        <kbd className="rounded border border-line px-1.5 text-[12px]">/</kbd>).
      </p>
      <dl className="space-y-2.5 text-[14px]">
        {examples.map(([example, meaning]) => (
          <div key={example} className="flex gap-4">
            <dt className="w-40 shrink-0">
              <Link href={`/search?q=${encodeURIComponent(example)}`} className="rounded bg-sunken px-2 py-0.5 font-mono text-[13px] text-ink hover:text-accent">
                {example}
              </Link>
            </dt>
            <dd className="text-muted">{meaning}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ModeLink({ href, active, title, children }: { href: string; active: boolean; title: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      title={title}
      aria-current={active ? "true" : undefined}
      className={`rounded-full px-3 py-1 transition-colors ${active ? "bg-sunken text-ink" : "text-muted hover:text-ink"}`}
    >
      {children}
    </Link>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={`rounded-full px-3 py-1 transition ${active ? "bg-ink text-paper" : "text-muted hover:bg-sunken hover:text-ink"}`}
    >
      {children}
    </Link>
  );
}
