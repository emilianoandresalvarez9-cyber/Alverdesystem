-- Tests de 20261129190000_ventas_simultaneas_sin_bloqueo_mutuo.sql.
--   B-04: la venta toma el candado global de stock al empezar, antes de bloquear lotes.
--   B-03: un solo faltante sin resolver por producto y sucursal, aunque lo cree la venta.
-- Roles: empleada (vende), administradora (resuelve el faltante).
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a1', 'admin-b03@test'),
  ('00000000-0000-0000-0000-0000000003e1', 'emp-b03@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true where id in ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-0000000003e1');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-0000000003a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.branches (id, name) values ('00000000-0000-0000-0000-000000003b01', 'Sucursal B03');
update public.profiles set branch_id = '00000000-0000-0000-0000-000000003b01'
  where id in ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-0000000003e1');

-- Producto por unidad sin ningún lote en la sucursal: la venta lo deja como faltante.
insert into public.products (id, name, base_unit) values ('00000000-0000-0000-0000-0000000003f1', 'Sin lotes B03', 'unit');
insert into public.product_presentations (id, product_id, name, base_quantity, sale_price)
  values ('00000000-0000-0000-0000-0000000003c1', '00000000-0000-0000-0000-0000000003f1', 'Unidad', 1, 500);

create temporary table venta_b03 (payload jsonb);
insert into venta_b03 values (jsonb_build_object('paymentMethod', 'cash',
  'items', jsonb_build_array(jsonb_build_object('presentationId', '00000000-0000-0000-0000-0000000003c1', 'quantity', 1, 'unitPrice', 500))));
grant select on venta_b03 to authenticated;

create or replace function pg_temp.candado_global_tomado() returns boolean language sql as $$
  select exists (
    select 1 from pg_locks
    where locktype = 'advisory' and pid = pg_backend_pid() and granted and objsubid = 1
      and classid::text::bigint = (hashtextextended('stock-floor:global', 0) >> 32) & 4294967295
      and objid::text::bigint = hashtextextended('stock-floor:global', 0) & 4294967295
  );
$$;

select is(pg_temp.candado_global_tomado(), false, 'Antes de vender, el candado global de stock está libre');

-- ---------- Empleada: dos ventas del producto sin lotes ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000003e1';
set role authenticated;
select ok(public.process_offline_sale(jsonb_build_object('localId', gen_random_uuid(), 'deviceId', gen_random_uuid(), 'kind', 'sale',
  'payload', (select payload from venta_b03))), 'Empleada: primera venta sin lotes');
reset role;

-- Esta venta no descontó ningún lote: si el candado global está tomado, lo tomó la venta al empezar.
select is(pg_temp.candado_global_tomado(), true,
  'B-04: la venta toma el candado global de stock al insertarse, antes de bloquear lotes');

set role authenticated;
select ok(public.process_offline_sale(jsonb_build_object('localId', gen_random_uuid(), 'deviceId', gen_random_uuid(), 'kind', 'sale',
  'payload', (select payload from venta_b03))), 'Empleada: segunda venta sin lotes');
reset role;

select is((select count(*)::int from public.missing_items
  where product_id = '00000000-0000-0000-0000-0000000003f1' and branch_id = '00000000-0000-0000-0000-000000003b01' and not resolved), 1,
  'B-03: dos ventas sin lotes dejan un solo faltante abierto');
select is((select count(*)::int from public.stock_warnings w join public.sales s on s.id = w.sale_id
  where s.branch_id = '00000000-0000-0000-0000-000000003b01' and w.message like 'Venta sin lotes%'), 2,
  'Cada venta conserva su aviso para la revisión de stock');

-- ---------- Administradora resuelve; una venta nueva vuelve a avisar ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000003a1';
set role authenticated;
update public.missing_items set resolved = true where product_id = '00000000-0000-0000-0000-0000000003f1';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000003e1';
select public.process_offline_sale(jsonb_build_object('localId', gen_random_uuid(), 'deviceId', gen_random_uuid(), 'kind', 'sale',
  'payload', (select payload from venta_b03)));
reset role;
select is((select count(*)::int from public.missing_items
  where product_id = '00000000-0000-0000-0000-0000000003f1' and not resolved), 1,
  'Resuelto el faltante, la venta siguiente sin lotes abre uno nuevo');

select * from finish();
rollback;
