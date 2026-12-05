import type { Collection } from "@symb/shared";
import type { Sql } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";

type Row = Record<string, unknown>;

function toCollection(r: Row): Collection {
  return {
    id: String(r.id),
    name: String(r.name),
    description: r.description == null ? null : String(r.description),
    coverItemId: r.cover_item_id == null ? null : String(r.cover_item_id),
    itemCount: Number(r.item_count ?? 0),
    createdAt: new Date(r.created_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

const columns = (sql: Sql) => sql`
  c.id, c.name, c.description, c.cover_item_id, c.created_at, c.updated_at,
  (select count(*)::int from public.item_collections ic where ic.collection_id = c.id) as item_count
`;

export async function listCollections(sql: Sql, userId: string): Promise<Collection[]> {
  const rows = await sql<Row[]>`
    select ${columns(sql)} from public.collections c
    where c.user_id = ${userId}
    order by c.updated_at desc, lower(c.name)
  `;
  return rows.map(toCollection);
}

export async function getCollection(sql: Sql, userId: string, id: string): Promise<Collection> {
  const [row] = await sql<Row[]>`
    select ${columns(sql)} from public.collections c where c.id = ${id} and c.user_id = ${userId}
  `;
  if (!row) throw notFound("Coleção");
  return toCollection(row);
}

export async function createCollection(
  sql: Sql,
  userId: string,
  input: { name: string; description?: string | null },
): Promise<Collection> {
  const [row] = await sql<Row[]>`
    insert into public.collections (user_id, name, description)
    values (${userId}, ${input.name}, ${input.description ?? null})
    on conflict (user_id, lower(name)) do nothing
    returning id
  `;
  if (!row) throw conflict(`Já existe uma coleção chamada "${input.name}"`);
  return getCollection(sql, userId, String(row.id));
}

export async function updateCollection(
  sql: Sql,
  userId: string,
  id: string,
  patch: { name?: string; description?: string | null; coverItemId?: string | null },
): Promise<Collection> {
  const fields: Record<string, string | null> = {};
  if (patch.name !== undefined) fields.name = patch.name;
  if (patch.description !== undefined) fields.description = patch.description;
  if (patch.coverItemId !== undefined) {
    if (patch.coverItemId) {
      const [owned] = await sql`select 1 from public.items where id = ${patch.coverItemId} and user_id = ${userId}`;
      if (!owned) throw badRequest("Item de capa não existe");
    }
    fields.cover_item_id = patch.coverItemId;
  }
  if (Object.keys(fields).length) {
    try {
      const rows = await sql`
        update public.collections set ${sql(fields)} where id = ${id} and user_id = ${userId} returning id
      `;
      if (!rows.length) throw notFound("Coleção");
    } catch (err) {
      if ((err as { code?: string }).code === "23505") throw conflict(`Já existe uma coleção chamada "${patch.name}"`);
      throw err;
    }
  }
  return getCollection(sql, userId, id);
}

/** Apaga a coleção. Os itens continuam na biblioteca. */
export async function deleteCollection(sql: Sql, userId: string, id: string): Promise<void> {
  const rows = await sql`delete from public.collections where id = ${id} and user_id = ${userId} returning id`;
  if (!rows.length) throw notFound("Coleção");
}
