-- Una foto por producto.
--
-- products.photo_path guarda la ruta de la foto dentro del bucket público «productos»
-- (<producto>/<número>.webp). La sube Administración desde la ficha del producto o en cantidad,
-- con archivos nombrados por código de barras. La lista de precios pública la devuelve para que
-- el sitio muestre la foto al lado de cada producto.

alter table public.products add column if not exists photo_path text;
alter table public.products drop constraint if exists products_photo_path_segura;
alter table public.products add constraint products_photo_path_segura
  check (photo_path is null or (
    photo_path ~ '^[A-Za-z0-9/_.-]+$'
    and photo_path !~ '(^|/)\.\.?(/|$)' and photo_path !~ '//' and photo_path !~ '/$'
  ));

comment on column public.products.photo_path is
  'Ruta de la foto del producto en el bucket público «productos». Nula: sin foto.';

-- La lista pública suma la foto. Cambia lo que devuelve, así que se borra y se vuelve a crear.
drop function if exists public.public_price_list(uuid);

create function public.public_price_list(p_branch_id uuid default null)
returns table (
  presentation_id uuid,
  product_id uuid,
  product_name text,
  brand_name text,
  category_name text,
  presentation_name text,
  sold_by_weight boolean,
  price numeric,
  availability text,
  photo_path text
)
language sql
stable
security definer
set search_path = public
as $$
  with branch as (
    select b.id
    from public.branches b
    where b.archived_at is null
      and b.id = coalesce(p_branch_id, public.default_branch_id())
  ),
  sellable as (
    select sl.presentation_id, sum(sl.current_quantity) as quantity
    from public.stock_lots sl
    join branch on branch.id = sl.branch_id
    join public.product_presentations spr on spr.id = sl.presentation_id
    join public.products sp on sp.id = spr.product_id
    where sl.current_quantity > 0
      and coalesce(
        public.effective_expiry_date(sl.manufacturer_expiry_date, sl.opened_at, sp.open_shelf_life_days)
          >= (now() at time zone 'America/Argentina/Buenos_Aires')::date,
        true)
    group by sl.presentation_id
  )
  select
    pr.id,
    p.id,
    p.name,
    b.name,
    c.name,
    pr.name,
    pr.sold_by_weight,
    public.effective_sale_price(pr.id, branch.id),
    case
      when coalesce(s.quantity, 0) <= 0 then 'sin_stock'
      when s.quantity <= (case when pr.sold_by_weight then 500 else 3 end) then 'ultimas'
      else 'disponible'
    end,
    p.photo_path
  from branch
  join public.products p on p.active
  join public.product_presentations pr on pr.product_id = p.id and pr.active
  left join public.brands b on b.id = p.brand_id
  left join public.categories c on c.id = p.category_id
  left join sellable s on s.presentation_id = pr.id
  where public.effective_sale_price(pr.id, branch.id) > 0
  order by p.name, p.id, pr.sold_by_weight desc, pr.base_quantity, pr.name;
$$;

revoke all on function public.public_price_list(uuid) from public;
grant execute on function public.public_price_list(uuid) to anon, authenticated;

comment on function public.public_price_list(uuid) is
  'Sitio público: productos con precio de la sucursal, disponibilidad y foto. Sin costos, lotes, códigos ni cantidades (RNF-04). Ejecutable sin sesión.';

do $storage$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('productos', 'productos', true, 2097152, array['image/webp', 'image/png', 'image/jpeg'])
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  execute 'drop policy if exists "productos: administración lee" on storage.objects';
  execute 'create policy "productos: administración lee" on storage.objects for select to authenticated using (bucket_id = ''productos'' and (select public.is_administrator()))';
  execute 'drop policy if exists "productos: administración sube" on storage.objects';
  execute 'create policy "productos: administración sube" on storage.objects for insert to authenticated with check (bucket_id = ''productos'' and (select public.is_administrator()))';
  execute 'drop policy if exists "productos: administración cambia" on storage.objects';
  execute 'create policy "productos: administración cambia" on storage.objects for update to authenticated using (bucket_id = ''productos'' and (select public.is_administrator())) with check (bucket_id = ''productos'' and (select public.is_administrator()))';
  execute 'drop policy if exists "productos: administración borra" on storage.objects';
  execute 'create policy "productos: administración borra" on storage.objects for delete to authenticated using (bucket_id = ''productos'' and (select public.is_administrator()))';
end
$storage$;
