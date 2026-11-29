-- Tests de las políticas de Storage del bucket «vitrina» (20261129160000): sólo administración
-- sube o cambia fotos; empleada y anon no. Con roles reales.
-- La prueba estricta del CI (PostgreSQL pelado) no tiene Storage: ahí corre un solo test que lo
-- dice, y cada aserción de Storage queda filtrada por el WHERE (no se evalúa).
begin;

-- Las consultas a Storage van como texto: en una base sin Storage no se pueden ni planificar.
create function pg_temp.n(query text) returns integer language plpgsql as $$
declare result integer;
begin
  execute query into result;
  return result;
end;
$$;
grant execute on function pg_temp.n(text) to anon, authenticated;
select plan(case when to_regclass('storage.objects') is null then 1 else 7 end);

select ok(true, 'Sin Storage en esta base: las políticas de «vitrina» se prueban con la CLI de Supabase')
  where to_regclass('storage.objects') is null;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e0a1', 'admin-storage@test'),
  ('00000000-0000-0000-0000-00000000e0e1', 'emp-storage@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e0e1');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000e0a1';
alter table public.profiles enable trigger audit_profiles_access;

select is(pg_temp.n($$select count(*)::int from storage.buckets where id = 'vitrina' and public$$), 1,
  'El bucket «vitrina» es público para leer por URL')
  where to_regclass('storage.objects') is not null;

-- ---------- Administradora ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e0a1';
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000e0a1","role":"authenticated"}';
set role authenticated;
select lives_ok($$insert into storage.objects (bucket_id, name, owner) values ('vitrina', 'test-producto/1.webp', '00000000-0000-0000-0000-00000000e0a1')$$,
  'Administradora: sube una foto a la vitrina')
  where to_regclass('storage.objects') is not null;
select is(pg_temp.n($q$select count(*)::int from storage.objects where bucket_id = 'vitrina' and name = 'test-producto/1.webp'$q$), 1,
  'Administradora: ve las fotos del bucket')
  where to_regclass('storage.objects') is not null;
reset role;

-- ---------- Empleada ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e0e1';
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000e0e1","role":"authenticated"}';
set role authenticated;
select throws_ok($$insert into storage.objects (bucket_id, name, owner) values ('vitrina', 'test-producto/2.webp', '00000000-0000-0000-0000-00000000e0e1')$$,
  '42501', null, 'Empleada: no sube fotos a la vitrina')
  where to_regclass('storage.objects') is not null;
select is(pg_temp.n($q$select count(*)::int from storage.objects where bucket_id = 'vitrina'$q$), 0,
  'Empleada: no lista las fotos del bucket')
  where to_regclass('storage.objects') is not null;
reset role;

-- ---------- Anon ----------
set request.jwt.claim.sub = '';
set request.jwt.claims = '{"role":"anon"}';
set role anon;
select throws_ok($$insert into storage.objects (bucket_id, name) values ('vitrina', 'test-producto/3.webp')$$,
  '42501', null, 'Anon: no sube fotos a la vitrina')
  where to_regclass('storage.objects') is not null;
reset role;

select is(pg_temp.n($q$select count(*)::int from storage.objects where bucket_id = 'vitrina' and name like 'test-producto/%'$q$), 1,
  'Sólo quedó la foto de la administradora')
  where to_regclass('storage.objects') is not null;

select * from finish();
rollback;
