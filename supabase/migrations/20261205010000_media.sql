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
