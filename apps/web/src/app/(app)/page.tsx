import { itemListQuerySchema, ITEM_TYPES, type ItemType } from "@symb/shared";
import Link from "next/link";
import { EmptyLibrary } from "@/components/empty-library";
import { LibraryGrid } from "@/components/library-grid";
import { getSql } from "@/lib/db";
import { plural, TYPE_LABEL_PLURAL } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { listItems } from "@/server/items";

type Search = { type?: string; tag?: string; collection?: string };

export default async function LibraryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireUser();
  const raw = await searchParams;
  const parsed = itemListQuerySchema.safeParse({ type: raw.type, tag: raw.tag });
  const query = parsed.success ? parsed.data : itemListQuerySchema.parse({});
  const sql = getSql();

  const [page, [stats], [tag]] = await Promise.all([
    listItems(sql, user.id, query),
    sql<{ total: number; filtered: number }[]>`
      select count(*)::int as total,
             count(*) filter (where ${query.type ? sql`type = ${query.type}` : sql`true`}
               and ${query.tag ? sql`exists (select 1 from public.item_tags it where it.item_id = id and it.tag_id = ${query.tag})` : sql`true`})::int as filtered
      from public.items where user_id = ${user.id}`,
    query.tag
      ? sql<{ id: string; name: string }[]>`select id, name from public.tags where id = ${query.tag} and user_id = ${user.id}`
      : Promise.resolve([] as { id: string; name: string }[]),
  ]);

  const qs = new URLSearchParams();
  if (query.type) qs.set("type", query.type);
  if (query.tag) qs.set("tag", query.tag);
  const href = (type?: ItemType) => {
    const p = new URLSearchParams(qs);
    if (type) p.set("type", type);
    else p.delete("type");
    const s = p.toString();
    return s ? `/?${s}` : "/";
  };

  if (stats?.total === 0) return <EmptyLibrary />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex flex-wrap gap-1.5 text-[13.5px]">
          <FilterChip href={href()} active={!query.type}>
            Tudo
          </FilterChip>
          {ITEM_TYPES.map((t) => (
            <FilterChip key={t} href={href(t)} active={query.type === t}>
              {TYPE_LABEL_PLURAL[t]}
            </FilterChip>
          ))}
        </div>
        {tag && (
          <Link
            href={query.type ? `/?type=${query.type}` : "/"}
            className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-[13px] text-accent"
            title="Remover filtro"
          >
            # {tag.name} <span aria-hidden>×</span>
          </Link>
        )}
        <p className="ml-auto text-[13px] text-muted">
          {stats && (query.type || query.tag) ? `${plural(stats.filtered, "item", "itens")} de ` : ""}
          {stats && plural(stats.total, "item", "itens")}
        </p>
      </div>

      {page.items.length === 0 ? (
        <p className="py-24 text-center font-serif text-lg italic text-muted">Nada por aqui com esse filtro.</p>
      ) : (
        <LibraryGrid initial={page} query={qs.toString()} />
      )}
    </div>
  );
}

function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 transition ${
        active ? "bg-ink text-paper" : "text-muted hover:bg-sunken hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}
