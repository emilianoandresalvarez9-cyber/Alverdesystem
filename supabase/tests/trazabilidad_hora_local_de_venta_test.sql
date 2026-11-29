-- Tests de 20261129120000_trazabilidad_hora_local_de_venta.sql (RF-60).
-- Roles: administradora (anula la venta y lee el historial), empleado y anon.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c1a1', 'admin-hora@test'),
  ('00000000-0000-0000-0000-00000000c1e1', 'emp-hora@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000c1a1', '00000000-0000-0000-0000-00000000c1e1');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000c1a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.branches (id, name) values ('00000000-0000-0000-0000-00000000c1b1', 'Central hora');
-- 05:05 UTC del 29/11 son las 02:05 en Buenos Aires; 01:30 UTC del 30/11 todavía es 29/11 allá.
insert into public.sales (id, local_id, user_id, branch_id, payment_method, occurred_at, total_amount) values
  ('00000000-0000-0000-0000-00000000c151', gen_random_uuid(), '00000000-0000-0000-0000-00000000c1e1', '00000000-0000-0000-0000-00000000c1b1', 'cash', '2026-11-29 05:05:00+00', 1500),
  ('00000000-0000-0000-0000-00000000c152', gen_random_uuid(), '00000000-0000-0000-0000-00000000c1e1', '00000000-0000-0000-0000-00000000c1b1', 'cash', '2026-11-30 01:30:00+00', 900);

-- ---------- Administradora ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c1a1';
set role authenticated;
select lives_ok($$update public.sales set status = 'voided'
  where id in ('00000000-0000-0000-0000-00000000c151', '00000000-0000-0000-0000-00000000c152')$$,
  'Administradora: anula las dos ventas');
select is((select entity_label from public.audit_history_search(null, 'sales', null, null, null, 50)
  where entity_id = '00000000-0000-0000-0000-00000000c151' limit 1), 'Venta 29/11 02:05',
  'La venta se nombra con la hora de Buenos Aires, no la UTC');
select is((select entity_label from public.audit_history_search(null, 'sales', null, null, null, 50)
  where entity_id = '00000000-0000-0000-0000-00000000c152' limit 1), 'Venta 29/11 22:30',
  'Cerca de la medianoche UTC conserva el día local');
reset role;

-- ---------- Empleado ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c1e1';
set role authenticated;
select is((select count(*)::int from public.audit_history_search(null, 'sales', null, null, null, 50)), 0,
  'Empleado: el historial no le devuelve nada');
reset role;

-- ---------- Anon ----------
set role anon;
select throws_ok($$select count(*) from public.audit_history_search(null, 'sales', null, null, null, 50)$$,
  '42501', null, 'Anon: no puede ejecutar la búsqueda del historial');
reset role;

select * from finish();
rollback;
