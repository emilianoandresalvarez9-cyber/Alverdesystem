-- Tests de 20261129150000_efectivo_contado_al_cerrar.sql (RF-32): el efectivo contado se carga
-- al cerrar el turno y después sólo lo corrige administración; el esperado lo sigue calculando
-- la base. Roles: cajera, administradora, anon.
begin;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c0a1', 'admin-contado@test'),
  ('00000000-0000-0000-0000-00000000c0e1', 'cajera-contado@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000c0e1');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000c0a1';
alter table public.profiles enable trigger audit_profiles_access;
insert into public.branches (id, name) values ('00000000-0000-0000-0000-00000000c0b1', 'Central contado');
update public.profiles set branch_id = '00000000-0000-0000-0000-00000000c0b1'
  where id in ('00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000c0e1');
insert into public.registers (id, branch_id, name) values
  ('00000000-0000-0000-0000-00000000c0c1', '00000000-0000-0000-0000-00000000c0b1', 'Caja contado');

-- ---------- Cajera ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c0e1';
set role authenticated;
select throws_ok($$insert into public.cash_shifts (register_id, user_id, initial_balance, counted_cash) values
  ('00000000-0000-0000-0000-00000000c0c1', '00000000-0000-0000-0000-00000000c0e1', 10000, 10000)$$,
  '42501', null, 'Cajera: no abre un turno con un efectivo contado ya puesto');
select lives_ok($$insert into public.cash_shifts (id, register_id, user_id, opened_at, initial_balance) values
  ('00000000-0000-0000-0000-00000000c051', '00000000-0000-0000-0000-00000000c0c1', '00000000-0000-0000-0000-00000000c0e1', now(), 10000)$$,
  'Cajera: abre su turno con $10.000');
select throws_ok($$update public.cash_shifts set counted_cash = 9000 where id = '00000000-0000-0000-0000-00000000c051'$$,
  '42501', null, 'Cajera: no carga el contado con el turno abierto');
select throws_ok($$update public.cash_shifts set status = 'closed', counted_cash = -1 where id = '00000000-0000-0000-0000-00000000c051'$$,
  '23514', null, 'Cajera: el contado no puede ser negativo');
select lives_ok($$update public.cash_shifts set status = 'closed', counted_cash = 9500 where id = '00000000-0000-0000-0000-00000000c051'$$,
  'Cajera: cierra el turno y carga lo que contó');
-- El turno cerrado ya no es de la cajera para modificar (política «modifica su turno abierto»).
update public.cash_shifts set counted_cash = 10000 where id = '00000000-0000-0000-0000-00000000c051';
reset role;

select is((select counted_cash from public.cash_shifts where id = '00000000-0000-0000-0000-00000000c051'), 9500.00::numeric,
  'Queda lo que contó la cajera al cerrar: después no lo puede cambiar');
select is((select final_balance from public.cash_shifts where id = '00000000-0000-0000-0000-00000000c051'), 10000.00::numeric,
  'El esperado lo sigue calculando la base: inicial sin ventas en efectivo');

-- ---------- Administradora ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c0a1';
set role authenticated;
select lives_ok($$update public.cash_shifts set counted_cash = 10000 where id = '00000000-0000-0000-0000-00000000c051'$$,
  'Administradora: corrige el contado de un turno cerrado');
reset role;
select ok(exists(select 1 from public.audit_history where entity = 'cash_shifts'
  and entity_id = '00000000-0000-0000-0000-00000000c051' and field = 'counted_cash' and new_value #>> '{}' = '10000.00'),
  'La corrección queda en el historial con el valor nuevo');

-- ---------- Anon ----------
set role anon;
select throws_ok($$update public.cash_shifts set counted_cash = 1 where id = '00000000-0000-0000-0000-00000000c051'$$,
  '42501', null, 'Anon: no toca los turnos');
reset role;

select * from finish();
rollback;
