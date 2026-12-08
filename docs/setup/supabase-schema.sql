-- symb: schema completo para colar no SQL Editor do Supabase (gerado das migrations em supabase/migrations).

-- ===== 20261205000000_init.sql =====
-- symb — schema inicial
-- Biblioteca pessoal: itens (link, highlight, imagem, nota), coleções, tags e tokens de API.
-- Escrita para Supabase (schemas `auth` e `extensions` já existem lá).

create schema if not exists extensions;
create extension if not exists vector    with schema extensions;
create extension if not exists pg_trgm   with schema extensions;
create extension if not exists unaccent  with schema extensions;

-- unaccent() não é IMMUTABLE, então não pode entrar numa coluna gerada.
-- Este wrapper fixa o dicionário e pode ser marcado como imutável com segurança.
create or replace function public.immutable_unaccent(text)
returns text
language sql
immutable parallel safe strict
set search_path = ''
as $$ select extensions.unaccent('extensions.unaccent'::regdictionary, $1) $$;

create type public.item_type as enum ('link', 'highlight', 'image', 'note');

-- ---------------------------------------------------------------------------
-- items
-- ---------------------------------------------------------------------------
create table public.items (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type             public.item_type not null,

  -- origem
  url              text,
  url_normalized   text,
  site_name        text,
  author           text,
  published_at     timestamptz,

  -- conteúdo
  title            text,
  description      text,
  cover_image_url  text,          -- og:image original
  cover_image_path text,          -- cópia no Storage
  image_url        text,          -- itens 'image': URL original da imagem
  image_path       text,          -- itens 'image': cópia no Storage
  image_alt        text,
  content_html     text,          -- artigo limpo (sanitizado) para modo leitura
  content_text     text,          -- texto puro (busca e embeddings)
  highlight_text   text,
  highlight_context text,         -- trecho ao redor do destaque
  note             text,
  parent_id        uuid references public.items (id) on delete set null,

  -- busca de texto
  search_tsv       tsvector generated always as (
      setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(coalesce(title, ''))), 'A')
   || setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(coalesce(highlight_text, '') || ' ' || coalesce(note, ''))), 'A')
   || setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(coalesce(description, '') || ' ' || coalesce(site_name, '') || ' ' || coalesce(author, ''))), 'B')
   || setweight(to_tsvector('simple'::regconfig, public.immutable_unaccent(left(coalesce(content_text, ''), 200000))), 'C')
  ) stored,

  -- busca semântica
  embedding        extensions.vector(1536),
  embedding_model  text,
  embedding_status text not null default 'pending'
                   check (embedding_status in ('pending', 'done', 'error')),
  embedding_error  text,
  embedded_at      timestamptz,

  metadata         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint items_link_needs_url      check (type <> 'link'      or url is not null),
  constraint items_highlight_needs_text check (type <> 'highlight' or highlight_text is not null),
  constraint items_image_needs_source  check (type <> 'image'     or image_url is not null or image_path is not null),
  constraint items_note_needs_text     check (type <> 'note'      or note is not null)
);

comment on table public.items is 'Tudo o que foi salvo. Sem limite de quantidade.';

create index items_feed_idx        on public.items (user_id, created_at desc, id desc);
create index items_type_feed_idx   on public.items (user_id, type, created_at desc, id desc);
create index items_parent_idx      on public.items (parent_id);
create index items_search_idx      on public.items using gin (search_tsv);
create index items_title_trgm_idx  on public.items using gin (title extensions.gin_trgm_ops);
create index items_embedding_idx   on public.items using hnsw (embedding extensions.vector_cosine_ops);
create index items_embedding_status_idx on public.items (embedding_status) where embedding_status <> 'done';
create unique index items_link_dedupe_idx on public.items (user_id, url_normalized) where type = 'link';

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger items_touch_updated_at
  before update on public.items
  for each row execute function public.touch_updated_at();

-- Conteúdo mudou → embedding precisa ser recalculado.
create or replace function public.items_mark_embedding_stale()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.title, new.description, new.note, new.highlight_text, new.content_text, new.image_alt)
     is distinct from
     (old.title, old.description, old.note, old.highlight_text, old.content_text, old.image_alt)
  then
    new.embedding_status := 'pending';
  end if;
  return new;
end $$;

create trigger items_mark_embedding_stale
  before update on public.items
  for each row execute function public.items_mark_embedding_stale();

-- ---------------------------------------------------------------------------
-- collections
-- ---------------------------------------------------------------------------
create table public.collections (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  description   text,
  cover_item_id uuid references public.items (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index collections_name_idx on public.collections (user_id, lower(name));

create trigger collections_touch_updated_at
  before update on public.collections
  for each row execute function public.touch_updated_at();

create table public.item_collections (
  item_id       uuid not null references public.items (id) on delete cascade,
  collection_id uuid not null references public.collections (id) on delete cascade,
  added_at      timestamptz not null default now(),
  primary key (item_id, collection_id)
);
create index item_collections_collection_idx on public.item_collections (collection_id, added_at desc);

-- ---------------------------------------------------------------------------
-- tags
-- ---------------------------------------------------------------------------
create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);
create unique index tags_name_idx on public.tags (user_id, lower(name));

create table public.item_tags (
  item_id uuid not null references public.items (id) on delete cascade,
  tag_id  uuid not null references public.tags (id) on delete cascade,
  primary key (item_id, tag_id)
);
create index item_tags_tag_idx on public.item_tags (tag_id);

-- ---------------------------------------------------------------------------
-- api_tokens (extensão do navegador). Guardamos só o hash SHA-256.
-- ---------------------------------------------------------------------------
create table public.api_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  name         text not null,
  token_prefix text not null,          -- primeiros caracteres, só para identificar na UI
  token_hash   text not null unique,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index api_tokens_user_idx on public.api_tokens (user_id);

-- ---------------------------------------------------------------------------
-- Row Level Security: cada linha só é visível para o dono.
-- O app acessa o banco pelo servidor (conexão direta) e sempre filtra por user_id;
-- a RLS é uma segunda barreira caso a chave anon/publicável seja usada diretamente.
-- ---------------------------------------------------------------------------
alter table public.items            enable row level security;
alter table public.collections      enable row level security;
alter table public.item_collections enable row level security;
alter table public.tags             enable row level security;
alter table public.item_tags        enable row level security;
alter table public.api_tokens       enable row level security;

create policy items_owner on public.items
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy collections_owner on public.collections
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy tags_owner on public.tags
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy api_tokens_owner on public.api_tokens
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy item_collections_owner on public.item_collections
  for all to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and i.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.items i where i.id = item_id and i.user_id = (select auth.uid()))
    and exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid()))
  );

create policy item_tags_owner on public.item_tags
  for all to authenticated
  using (exists (select 1 from public.items i where i.id = item_id and i.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.items i where i.id = item_id and i.user_id = (select auth.uid()))
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = (select auth.uid()))
  );

-- ===== 20261205010000_media.sql =====
-- Bucket privado para as cópias das imagens (itens 'image' e capas de links).
-- Nada é público: o app serve as imagens por /api/media/..., só para você.
-- Caminho dos arquivos: <user_id>/<sha256>.<ext> (a mesma imagem salva duas vezes vira um arquivo só).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media', 'media', false, 26214400,
            array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml'])
    on conflict (id) do nothing;
  end if;
end $$;

-- Para achar rápido os itens cujas imagens ainda não foram copiadas.
create index if not exists items_media_pending_idx on public.items (user_id)
  where (image_url is not null and image_path is null)
     or (cover_image_url is not null and cover_image_path is null);

-- Para saber se um arquivo ainda é usado antes de apagá-lo.
create index if not exists items_image_path_idx on public.items (user_id, image_path) where image_path is not null;
create index if not exists items_cover_path_idx on public.items (user_id, cover_image_path) where cover_image_path is not null;

-- ===== 20261206000000_search.sql =====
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

-- ===== 20261207000000_embeddings.sql =====
-- Etapa (f): ideias relacionadas e busca por sentido.
-- Embeddings de 384 dimensões: o modelo local gratuito (multilingual-e5-small, roda no navegador)
-- tem esse tamanho, e o text-embedding-3-small da OpenAI também pode gerar 384. Trocar de
-- provedor não muda o schema: os itens são só indexados de novo (embedding_model diferente).

-- Colunas escritas pelo sistema (índice, cópias de imagem, metadados técnicos) não contam
-- como "editado": updated_at muda só quando você muda o item.
create or replace function public.items_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
declare
  ignored text[] := array['updated_at', 'search_tsv', 'tag_names', 'metadata', 'image_path', 'cover_image_path',
                          'embedding', 'embedding_model', 'embedding_status', 'embedding_error', 'embedded_at'];
begin
  if (to_jsonb(new) - ignored) is distinct from (to_jsonb(old) - ignored) then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop index if exists public.items_embedding_idx;
alter table public.items alter column embedding type extensions.vector(384) using null;
update public.items set embedding_status = 'pending', embedding_model = null, embedding_error = null, embedded_at = null;

create index items_embedding_idx on public.items using hnsw (embedding extensions.vector_cosine_ops);

-- Fila de indexação: o que falta por usuário, mais novos primeiro.
drop index if exists public.items_embedding_status_idx;
create index items_embedding_pending_idx on public.items (user_id, created_at desc)
  where embedding_status = 'pending';
