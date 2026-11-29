-- Vitrinas del sitio público: Destacados y Novedades, elegidas desde Administración.
--
-- Hasta ahora los productos de las dos vitrinas del sitio (alverde-sitio) estaban fijos en su
-- código. Ahora administración elige qué producto va en cada una, con su foto y un texto corto.
--
--   showcase_items        qué producto va en qué vitrina, en qué orden, con qué foto y texto.
--                         Sólo administración la lee y la cambia.
--   public_showcase()     lo que el sitio necesita para mostrarlas, sin sesión: vitrina,
--                         orden, producto, marca, texto y ruta de la foto. El precio y la
--                         disponibilidad los sigue dando public_price_list.
--   bucket «vitrina»      las fotos. Público para leer (el sitio las muestra); sólo
--                         administración sube, cambia o borra. Hasta 2 MB, WebP/PNG/JPEG.
--
-- Lo de Storage va dentro de un bloque que no hace nada si la base no tiene Storage (la prueba
-- de migraciones en PostgreSQL pelado del CI).

create table if not exists public.showcase_items (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('destacados', 'novedades')),
  product_id uuid not null references public.products(id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  photo_path text check (photo_path is null or photo_path ~ '^[a-z0-9][a-z0-9/_.-]{0,199}$'),
  story text check (story is null or char_length(story) <= 240),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (section, product_id)
);

comment on table public.showcase_items is
  'Vitrinas del sitio público (Destacados y Novedades). Sólo administración.';

alter table public.showcase_items enable row level security;

drop policy if exists "administración maneja las vitrinas" on public.showcase_items;
create policy "administración maneja las vitrinas" on public.showcase_items
  for all to authenticated
  using ((select public.is_administrator()))
  with check ((select public.is_administrator()));

revoke all on public.showcase_items from anon, public;
grant select, insert, update, delete on public.showcase_items to authenticated;

create or replace function public.touch_showcase_item()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists showcase_items_touch on public.showcase_items;
create trigger showcase_items_touch before update on public.showcase_items
  for each row execute function public.touch_showcase_item();

create or replace function public.public_showcase()
returns table (
  section text,
  "position" integer,
  product_id uuid,
  product_name text,
  brand_name text,
  story text,
  photo_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select s.section, s.position, p.id, p.name, b.name, s.story, s.photo_path
  from public.showcase_items s
  join public.products p on p.id = s.product_id
  left join public.brands b on b.id = p.brand_id
  where p.active and s.photo_path is not null
  order by s.section, s.position, p.name, s.id;
$$;

revoke all on function public.public_showcase() from public;
grant execute on function public.public_showcase() to anon, authenticated;

comment on function public.public_showcase() is
  'Sitio público: productos de las vitrinas con su foto y texto. Sin precios, costos ni stock (RNF-04). Ejecutable sin sesión.';

do $storage$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('vitrina', 'vitrina', true, 2097152, array['image/webp', 'image/png', 'image/jpeg'])
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  execute 'drop policy if exists "vitrina: administración lee" on storage.objects';
  execute 'create policy "vitrina: administración lee" on storage.objects for select to authenticated using (bucket_id = ''vitrina'' and (select public.is_administrator()))';
  execute 'drop policy if exists "vitrina: administración sube" on storage.objects';
  execute 'create policy "vitrina: administración sube" on storage.objects for insert to authenticated with check (bucket_id = ''vitrina'' and (select public.is_administrator()))';
  execute 'drop policy if exists "vitrina: administración cambia" on storage.objects';
  execute 'create policy "vitrina: administración cambia" on storage.objects for update to authenticated using (bucket_id = ''vitrina'' and (select public.is_administrator())) with check (bucket_id = ''vitrina'' and (select public.is_administrator()))';
  execute 'drop policy if exists "vitrina: administración borra" on storage.objects';
  execute 'create policy "vitrina: administración borra" on storage.objects for delete to authenticated using (bucket_id = ''vitrina'' and (select public.is_administrator()))';
end
$storage$;
