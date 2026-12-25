-- Descripción de cada producto.
--
-- products.description es opcional: para qué se usa el producto o sus características (variedades,
-- prensado, acidez). La escribe Administración en la ficha y la ve cualquiera en el sitio, porque la
-- lista de precios pública la devuelve. No es label_text, que es el rótulo legal (ingredientes y
-- alérgenos). Los productos ya cargados quedan sin descripción y no cambian.

-- Si la base está ocupada, falla enseguida en vez de dejar esperando a la caja.
set local lock_timeout = '5s';

alter table public.products add column if not exists description text;
alter table public.products drop constraint if exists products_description_valida;
alter table public.products add constraint products_description_valida
  check (description is null or (btrim(description) <> '' and char_length(description) <= 2000));

comment on column public.products.description is
  'Descripción opcional que se ve en el sitio público: usos y características. Hasta 2000 caracteres. Nula: sin descripción.';

-- La lista pública suma la descripción. Cambia lo que devuelve, así que se borra y se vuelve a crear.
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
  photo_path text,
  description text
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
    p.photo_path,
    p.description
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
  'Sitio público: productos con precio de la sucursal, disponibilidad, foto y descripción. Sin costos, lotes, códigos ni cantidades (RNF-04). Ejecutable sin sesión.';
