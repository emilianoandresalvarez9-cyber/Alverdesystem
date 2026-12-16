-- Tests de 20261216175549_pedidos_de_clientes.sql: los pedidos de clientes los ve y los maneja
-- sólo administración. Roles: administradora, empleada, administradora dada de baja, anon.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e0a1', 'admin-pedidos@test'),
  ('00000000-0000-0000-0000-00000000e0e1', 'emp-pedidos@test'),
  ('00000000-0000-0000-0000-00000000e0a2', 'admin-baja-pedidos@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e0e1');
update public.profiles set role = 'administrator'
  where id in ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e0a2');
alter table public.profiles enable trigger audit_profiles_access;

-- ---------- Administradora ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e0a1';
set role authenticated;
select lives_ok($$insert into public.customer_orders (customer_name, phone, requested, note) values
  ('Cliente pedido test', '11 1234-5678', 'Tierra abonada test', 'Avisar por WhatsApp')$$,
  'Administradora: carga un pedido');
select is((select status from public.customer_orders where customer_name = 'Cliente pedido test'), 'pendiente',
  'Un pedido nuevo nace pendiente');
select is((select created_by from public.customer_orders where customer_name = 'Cliente pedido test'),
  '00000000-0000-0000-0000-00000000e0a1'::uuid, 'Queda registrado quién lo cargó');
select throws_ok($$insert into public.customer_orders (customer_name, requested) values ('  ', 'algo')$$,
  '23514', null, 'Sin nombre de cliente no se guarda');
select throws_ok($$insert into public.customer_orders (customer_name, requested) values ('Alguien', '')$$,
  '23514', null, 'Sin lo que pide no se guarda');
select throws_ok($$update public.customer_orders set status = 'perdido' where customer_name = 'Cliente pedido test'$$,
  '23514', null, 'Sólo los cuatro estados: pendiente, avisado, entregado, cancelado');
select lives_ok($$update public.customer_orders set status = 'avisado' where customer_name = 'Cliente pedido test'$$,
  'Administradora: lo marca como avisado');
reset role;

-- ---------- Empleada ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e0e1';
set role authenticated;
select is((select count(*)::int from public.customer_orders), 0, 'Empleada: no ve los pedidos');
select throws_ok($$insert into public.customer_orders (customer_name, requested) values ('Otra', 'Algo')$$,
  '42501', null, 'Empleada: no carga pedidos');
update public.customer_orders set status = 'cancelado';
delete from public.customer_orders;
reset role;
select is((select status from public.customer_orders where customer_name = 'Cliente pedido test'), 'avisado',
  'Empleada: no cambia ni borra pedidos');

-- ---------- Administradora dada de baja ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e0a2';
set role authenticated;
select is((select count(*)::int from public.customer_orders), 0, 'Administración inactiva: no ve los pedidos');
reset role;

-- ---------- Anon ----------
set role anon;
select throws_ok($$select count(*) from public.customer_orders$$, '42501', null, 'Anon: no lee los pedidos');
reset role;

-- ---------- Administradora borra ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e0a1';
set role authenticated;
select lives_ok($$delete from public.customer_orders where customer_name = 'Cliente pedido test'$$,
  'Administradora: borra un pedido');
reset role;
select is((select count(*)::int from public.customer_orders where customer_name = 'Cliente pedido test'), 0,
  'El pedido borrado ya no está');

select * from finish();
rollback;
