-- Etapa (e): busca de texto.
-- O índice de busca passa a incluir os nomes das tags e o texto alternativo das imagens.
-- Os nomes das tags ficam copiados em items.tag_names, mantidos por gatilhos.

alter table public.items add column if not exists tag_names text not null default '';

update public.items i
set tag_names = coalesce((
  select string_agg(t.name, ' ' order by lower(t.name))
  from public.item_tags it join public.tags t on t.id = it.tag_id
  where it.item_id = i.id), '');

-- Coluna gerada não pode ser alterada: recria (a tabela é reescrita uma vez).
drop index if exists public.items_search_idx;
alter table public.items drop column search_tsv;
alter table public.items add column search_tsv tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(coalesce(title, '') || ' ' || tag_names)), 'A')
 || setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(coalesce(highlight_text, '') || ' ' || coalesce(note, ''))), 'A')
 || setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(
      coalesce(description, '') || ' ' || coalesce(image_alt, '') || ' ' || coalesce(site_name, '') || ' ' || coalesce(author, ''))), 'B')
 || setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(left(coalesce(content_text, ''), 200000))), 'C')
) stored;
create index items_search_idx on public.items using gin (search_tsv);

-- Mantém tag_names em dia.
create or replace function public.items_refresh_tag_names(item_ids uuid[])
returns void language sql set search_path = '' as $$
  update public.items i
  set tag_names = coalesce((
    select string_agg(t.name, ' ' order by lower(t.name))
    from public.item_tags it join public.tags t on t.id = it.tag_id
    where it.item_id = i.id), '')
  where i.id = any(item_ids);
$$;


-- Tabelas de transição só podem ter um evento por gatilho: um para cada.
create or replace function public.item_tags_inserted()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.items_refresh_tag_names(array(select distinct item_id from new_rows));
  return null;
end $$;

create or replace function public.item_tags_deleted()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.items_refresh_tag_names(array(select distinct item_id from old_rows));
  return null;
end $$;


create trigger item_tags_after_insert
  after insert on public.item_tags
  referencing new table as new_rows
  for each statement execute function public.item_tags_inserted();

create trigger item_tags_after_delete
  after delete on public.item_tags
  referencing old table as old_rows
  for each statement execute function public.item_tags_deleted();

-- Renomear uma tag atualiza os itens que a usam.
create or replace function public.tags_renamed()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.items_refresh_tag_names(array(select item_id from public.item_tags where tag_id = new.id));
  return null;
end $$;

create trigger tags_after_rename
  after update of name on public.tags
  for each row when (old.name is distinct from new.name)
  execute function public.tags_renamed();

-- Mudar só as tags (ou renomear uma tag) não conta como "editado" no item.
create or replace function public.items_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'tag_names' - 'updated_at' - 'search_tsv')
     is distinct from (to_jsonb(old) - 'tag_names' - 'updated_at' - 'search_tsv') then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger items_touch_updated_at on public.items;
create trigger items_touch_updated_at
  before update on public.items
  for each row execute function public.items_touch_updated_at();
