-- Tests de 20261128120000_auditoria_productos_sin_duplicar.sql (B-01, RF-60).
-- Roles: administradora (cambia productos y lee el historial), empleado y anon.
begin;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000b1a1', 'admin-b01@test'),
  ('00000000-0000-0000-0000-00000000b1e1', 'emp-b01@test');
-- Vale con cuentas que nacen activas o inactivas: el personal de la prueba queda activo, sin historial.
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000b1a1', '00000000-0000-0000-0000-00000000b1e1');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000b1a1';
alter table public.profiles enable trigger audit_profiles_access;

select is((select count(*)::int from pg_trigger where tgrelid = 'public.products'::regclass and tgname = 'products_audit'), 0,
  'El trigger duplicado products_audit ya no existe');
select is((select count(*)::int from pg_trigger where tgrelid = 'public.products'::regclass and tgname = 'trg_audit_products'), 1,
  'Queda el trigger de historial común a todas las tablas');
select is((select count(*)::int from public.audit_history where entity = 'product'), 0,
  'No quedan filas con la entidad vieja «product»');

-- ---------- Administradora ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b1a1';
set role authenticated;
select lives_ok($$insert into public.products (id, name, base_unit) values ('00000000-0000-0000-0000-00000000b1f1', 'Avena B01', 'gram')$$,
  'Administradora: crea un producto');
select is((select count(*)::int from public.audit_history where entity_id = '00000000-0000-0000-0000-00000000b1f1'), 0,
  'Crear un producto no llena el historial (antes dejaba una fila por columna)');
select lives_ok($$update public.products set name = 'Avena arrollada B01' where id = '00000000-0000-0000-0000-00000000b1f1'$$,
  'Administradora: cambia el nombre');
select is((select count(*)::int from public.audit_history where entity_id = '00000000-0000-0000-0000-00000000b1f1'), 1,
  'Un cambio queda una sola vez en el historial');
select is((select entity || ' ' || field || ' ' || (old_value #>> '{}') || ' -> ' || (new_value #>> '{}') || ' ' || user_id::text
  from public.audit_history where entity_id = '00000000-0000-0000-0000-00000000b1f1'),
  'products name Avena B01 -> Avena arrollada B01 00000000-0000-0000-0000-00000000b1a1',
  'Con la entidad «products», el valor anterior, el nuevo y quién lo hizo');
select is((select entity_label from public.audit_history_search('arrollada', null, null, null, null, 50) limit 1), 'Avena arrollada B01',
  'RF-60: el historial lo encuentra por el nombre del producto');
reset role;

-- ---------- Empleado ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b1e1';
set role authenticated;
select is((select count(*)::int from public.audit_history), 0, 'Empleado: no lee el historial');
reset role;

-- ---------- anon ----------
set role anon;
select throws_ok($$select count(*) from public.audit_history$$, '42501', null, 'anon: no lee el historial');
reset role;

select * from finish();
rollback;
