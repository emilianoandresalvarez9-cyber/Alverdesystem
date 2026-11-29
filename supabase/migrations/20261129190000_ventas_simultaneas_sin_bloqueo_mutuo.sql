-- B-04 (RF-38, dos cajas a la vez): dos ventas simultáneas con varios productos se trababan entre sí.
--
-- process_offline_sale bloquea los lotes de cada producto (select … for update) y recién al
-- descontar el primero toma el candado global de stock (stock-floor:global, 20261010090000). Con
-- dos cajas vendiendo [A, C, B] y [B, A] a la vez, una tenía el candado global y esperaba los
-- lotes de B; la otra tenía los lotes de B y esperaba el candado global: «deadlock detected». La
-- caja reintentaba y la venta llegaba tarde. Reproducido en el arnés local: 67 de 180 ventas
-- concurrentes fallaban así.
--
-- Arreglo: tomar el mismo candado global al empezar la venta (al insertar en sales) y al anularla
-- (al cambiar sales.status), antes de bloquear cualquier lote. Las ventas ya se serializaban en
-- ese candado: ahora lo toman en el mismo orden y no hay espera circular. No cambia ninguna regla
-- de stock ni el resultado de una venta.

drop trigger if exists sales_stock_lock_before_insert on public.sales;
create trigger sales_stock_lock_before_insert
  before insert on public.sales
  for each statement execute function public.lock_stock_floor_statement();

drop trigger if exists sales_stock_lock_before_status_update on public.sales;
create trigger sales_stock_lock_before_status_update
  before update of status on public.sales
  for each statement execute function public.lock_stock_floor_statement();

-- B-03: cada venta de un producto sin lotes en la sucursal dejaba un faltante nuevo en la lista de
-- reposición. apply_offline_operation ya respetaba «uno abierto por producto y sucursal»; la venta
-- no. Este trigger aplica la regla a cualquier alta: si ya hay uno sin resolver para ese producto y
-- esa sucursal, no se agrega otro. El aviso de la venta (stock_warnings) se sigue guardando.
create or replace function public.missing_items_one_open()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- security invoker: la búsqueda pasa por RLS de quien inserta. Una cuenta dada de baja no ve
  -- ningún faltante, su alta sigue de largo y RLS la rechaza (no se vuelve un alta silenciosa).
  -- Desde process_offline_sale (security definer) se ven todos.
  perform pg_advisory_xact_lock(hashtextextended(
    'missing-item:' || new.product_id::text || ':' || coalesce(new.branch_id::text, ''), 0
  ));
  if exists (
    select 1 from public.missing_items m
    where m.product_id = new.product_id
      and m.branch_id is not distinct from new.branch_id
      and not m.resolved
  ) then
    return null;
  end if;
  return new;
end;
$$;

revoke all on function public.missing_items_one_open() from public, anon, authenticated;

-- El nombre empieza con «trg_missing_items_z» para correr después de trg_missing_items_branch, que
-- completa la sucursal (los triggers BEFORE del mismo evento corren en orden alfabético).
drop trigger if exists trg_missing_items_z_one_open on public.missing_items;
create trigger trg_missing_items_z_one_open
  before insert on public.missing_items
  for each row execute function public.missing_items_one_open();

comment on function public.missing_items_one_open() is
  'B-03: un solo faltante sin resolver por producto y sucursal, venga de la venta o de un reporte.';
