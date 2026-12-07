-- Tests de 20261206120000_foto_por_producto.sql: la foto de cada producto la guarda Administración,
-- la ve cualquiera en la lista de precios pública y la ruta no puede salirse de su carpeta.
-- Roles: anon (visitante), empleado activo y administradora.
-- La prueba estricta del CI (PostgreSQL pelado) no tiene Storage: ahí las dos aserciones del bucket
-- se cambian por una que lo dice. Las consultas a Storage van como texto para poder planificarse.
begin;

create function pg_temp.n(query text) returns integer language plpgsql as $$
declare result integer;
begin
  execute query into result;
  return result;
end;
$$;
select plan(case when to_regclass('storage.buckets') is null then 8 else 9 end);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000fa01', 'admin-foto@test'),
  ('00000000-0000-0000-0000-00000000fe01', 'emp-foto@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-00000000fe01');
alter table public.profiles enable trigger audit_profiles_access;
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000fa01';

insert into public.branches (id, name, created_at) values ('00000000-0000-0000-0000-00000000fb01', 'Centro foto', '1990-01-01T00:00:00Z');
insert into public.products (id, name, base_unit, active) values
  ('00000000-0000-0000-0000-00000000ff01', 'Producto con foto', 'unit', true);
insert into public.product_presentations (id, product_id, name, base_quantity, sale_price) values
  ('00000000-0000-0000-0000-00000000fc01', '00000000-0000-0000-0000-00000000ff01', 'Unidad', 1, 1000);

-- ---------- La ruta no puede salirse de su carpeta ----------
select throws_ok($$update public.products set photo_path = 'a/../../vitrina/x.webp' where id = '00000000-0000-0000-0000-00000000ff01'$$,
  '23514', null, 'una ruta con «..» se rechaza');
select throws_ok($$update public.products set photo_path = 'a//x.webp' where id = '00000000-0000-0000-0000-00000000ff01'$$,
  '23514', null, 'una ruta con barras dobles se rechaza');
select throws_ok($$update public.products set photo_path = 'a/x.webp?y=1' where id = '00000000-0000-0000-0000-00000000ff01'$$,
  '23514', null, 'una ruta con caracteres raros se rechaza');

-- ---------- Bucket y permisos ----------
select ok(true, 'Sin Storage en esta base: el bucket «productos» se prueba con la CLI de Supabase')
  where to_regclass('storage.buckets') is null;
select is(pg_temp.n($$select count(*)::int from storage.buckets where id = 'productos' and public$$), 1,
  'el bucket «productos» es público (el sitio lee las fotos sin sesión)')
  where to_regclass('storage.buckets') is not null;
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'productos: administración %'), 4,
  'sólo Administración lee, sube, cambia y borra fotos de productos')
  where to_regclass('storage.buckets') is not null;

-- ---------- Empleado: no cambia la foto ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000fe01';
set role authenticated;
update public.products set photo_path = '00000000-0000-0000-0000-00000000ff01/1.webp' where id = '00000000-0000-0000-0000-00000000ff01';
reset role;
select is((select photo_path from public.products where id = '00000000-0000-0000-0000-00000000ff01'), null, 'un empleado no puede ponerle foto a un producto');

-- ---------- Administradora: la pone ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000fa01';
set role authenticated;
update public.products set photo_path = '00000000-0000-0000-0000-00000000ff01/1.webp' where id = '00000000-0000-0000-0000-00000000ff01';
reset role;
select is((select photo_path from public.products where id = '00000000-0000-0000-0000-00000000ff01'), '00000000-0000-0000-0000-00000000ff01/1.webp',
  'Administración le pone la foto al producto');

-- ---------- Visitante: la ve en la lista pública ----------
set role anon;
select is((select photo_path from public.public_price_list('00000000-0000-0000-0000-00000000fb01') where product_id = '00000000-0000-0000-0000-00000000ff01'),
  '00000000-0000-0000-0000-00000000ff01/1.webp', 'la lista de precios pública devuelve la foto');
reset role;
select is(has_function_privilege('anon', 'public.public_price_list(uuid)', 'execute'), true, 'anon sigue ejecutando la lista de precios después de recrearla');

select * from finish();
rollback;
