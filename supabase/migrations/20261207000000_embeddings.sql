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
