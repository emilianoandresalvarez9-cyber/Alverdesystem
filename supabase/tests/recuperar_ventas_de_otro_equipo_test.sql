-- Tests de 20261129220000_recuperar_ventas_de_otro_equipo.sql.
-- Administración recupera en su equipo la venta sin enviar de la caja de una empleada.
-- Roles: administradora (recupera), empleada dueña del turno, otra empleada.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000004a1', 'admin-rec@test'),
  ('00000000-0000-0000-0000-0000000004e1', 'emp-rec@test'),
  ('00000000-0000-0000-0000-0000000004e2', 'emp2-rec@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-0000000004e1', '00000000-0000-0000-0000-0000000004e2');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-0000000004a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.branches (id, name) values ('00000000-0000-0000-0000-000000004b01', 'Sucursal REC');
update public.profiles set branch_id = '00000000-0000-0000-0000-000000004b01'
  where id in ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-0000000004e1', '00000000-0000-0000-0000-0000000004e2');
insert into public.registers (id, branch_id, name) values ('00000000-0000-0000-0000-0000000004c1', '00000000-0000-0000-0000-000000004b01', 'Caja REC');
insert into public.cash_shifts (id, register_id, user_id) values
  ('00000000-0000-0000-0000-0000000004d1', '00000000-0000-0000-0000-0000000004c1', '00000000-0000-0000-0000-0000000004e1');

insert into public.products (id, name, base_unit) values ('00000000-0000-0000-0000-0000000004f1', 'Producto REC', 'unit');
insert into public.product_presentations (id, product_id, name, base_quantity, sale_price)
  values ('00000000-0000-0000-0000-0000000004f2', '00000000-0000-0000-0000-0000000004f1', 'Unidad', 1, 300);
insert into public.stock_lots (presentation_id, initial_quantity, current_quantity, purchase_cost, status, received_at, branch_id)
  values ('00000000-0000-0000-0000-0000000004f2', 10, 10, 100, 'open', now(), '00000000-0000-0000-0000-000000004b01');

create temporary table venta_rec (payload jsonb);
insert into venta_rec values (jsonb_build_object('localId', '00000000-0000-0000-0000-0000000004aa', 'deviceId', '00000000-0000-0000-0000-0000000004bb',
  'kind', 'sale', 'payload', jsonb_build_object('shiftId', '00000000-0000-0000-0000-0000000004d1', 'paymentMethod', 'cash',
  'items', jsonb_build_array(jsonb_build_object('presentationId', '00000000-0000-0000-0000-0000000004f2', 'quantity', 1, 'unitPrice', 300)))));
grant select on venta_rec to authenticated;

-- ---------- Otra empleada: no puede enviar ventas de un turno ajeno ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004e2';
set role authenticated;
select throws_ok($$ select public.process_offline_sale((select payload from venta_rec)) $$, '42501', 'El turno pertenece a otro usuario.',
  'Otra empleada no puede enviar la venta de un turno ajeno');
reset role;

-- ---------- Administradora: recupera la venta del equipo perdido ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004a1';
set role authenticated;
select ok(public.process_offline_sale((select payload from venta_rec)), 'Administración envía la venta recuperada del turno de la empleada');
select ok(public.process_offline_sale((select payload from venta_rec)), 'Reenviar el mismo respaldo no falla');
reset role;

select is((select count(*)::int from public.sales where local_id = '00000000-0000-0000-0000-0000000004aa'), 1,
  'La venta recuperada se registra una sola vez');
select is((select user_id from public.sales where local_id = '00000000-0000-0000-0000-0000000004aa'),
  '00000000-0000-0000-0000-0000000004e1'::uuid, 'La venta queda a nombre de la empleada que la cobró');
select is((select received_by from public.offline_operations where local_id = '00000000-0000-0000-0000-0000000004aa'),
  '00000000-0000-0000-0000-0000000004a1'::uuid, 'La operación guarda que la recibió administración');

-- ---------- Empleada dueña: sus ventas siguen igual ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004e1';
set role authenticated;
select ok(public.process_offline_sale(jsonb_set(jsonb_set((select payload from venta_rec), '{localId}', to_jsonb(gen_random_uuid()::text)),
  '{deviceId}', to_jsonb(gen_random_uuid()::text))), 'La empleada sigue enviando las ventas de su turno');
reset role;

select * from finish();
rollback;
