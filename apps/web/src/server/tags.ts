import type { Tag } from "@symb/shared";
import type { Sql } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";

export async function listTags(sql: Sql, userId: string): Promise<Tag[]> {
  const rows = await sql<{ id: string; name: string; item_count: number }[]>`
    select t.id, t.name, count(it.item_id)::int as item_count
    from public.tags t left join public.item_tags it on it.tag_id = t.id
    where t.user_id = ${userId}
    group by t.id
    order by lower(t.name)
  `;
  return rows.map((r) => ({ id: r.id, name: r.name, itemCount: r.item_count }));
}

export async function renameTag(sql: Sql, userId: string, id: string, name: string): Promise<Tag> {
  try {
    const rows = await sql`update public.tags set name = ${name} where id = ${id} and user_id = ${userId} returning id`;
    if (!rows.length) throw notFound("Tag");
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw conflict(`Já existe a tag "${name}". Use "juntar tags" para unificá-las.`);
    }
    throw err;
  }
  const tags = await listTags(sql, userId);
  return tags.find((t) => t.id === id)!;
}

/** Move todos os itens das tags de origem para a tag de destino e apaga as de origem. */
export async function mergeTags(sql: Sql, userId: string, sourceIds: string[], targetId: string): Promise<Tag> {
  const sources = [...new Set(sourceIds)].filter((id) => id !== targetId);
  if (!sources.length) throw badRequest("Escolha ao menos uma tag diferente da de destino");
  await sql.begin(async (tx) => {
    const owned = await tx<{ id: string }[]>`
      select id from public.tags where user_id = ${userId} and id = any(${[...sources, targetId]}::uuid[])
    `;
    if (owned.length !== sources.length + 1) throw notFound("Tag");
    await tx`
      insert into public.item_tags (item_id, tag_id)
      select item_id, ${targetId} from public.item_tags where tag_id = any(${sources}::uuid[])
      on conflict do nothing
    `;
    await tx`delete from public.tags where user_id = ${userId} and id = any(${sources}::uuid[])`;
  });
  const tags = await listTags(sql, userId);
  return tags.find((t) => t.id === targetId)!;
}

export async function deleteTag(sql: Sql, userId: string, id: string): Promise<void> {
  const rows = await sql`delete from public.tags where id = ${id} and user_id = ${userId} returning id`;
  if (!rows.length) throw notFound("Tag");
}
