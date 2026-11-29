-- Tests de 20261129160000_vitrinas_del_sitio.sql: las vitrinas las arma administración y el
-- sitio las lee sin sesión, sólo con lo publicable. Roles: administradora, empleada, anon.
begin;
select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000d0a1', 'admin-vitrina@test'),
  ('00000000-0000-0000-0000-00000000d0e1', 'emp-vitrina@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000d0a1', '00000000-0000-0000-0000-00000000d0e1');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000d0a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.brands (id, name) values ('00000000-0000-0000-0000-00000000d0b1', 'Pampa Vida test');
insert into public.products (id, name, base_unit, brand_id) values
  ('00000000-0000-0000-0000-00000000d0f1', 'Leche de almendras test', 'unit', '00000000-0000-0000-0000-00000000d0b1'),
  ('00000000-0000-0000-0000-00000000d0f2', 'Tofu test', 'unit', null),
  ('00000000-0000-0000-0000-00000000d0f3', 'Archivado test', 'unit', null);
update public.products set active = false where id = '00000000-0000-0000-0000-00000000d0f3';

-- ---------- Administradora ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d0a1';
set role authenticated;
select lives_ok($$insert into public.showcase_items (section, product_id, position, photo_path, story) values
  ('novedades', '00000000-0000-0000-0000-00000000d0f1', 0, '00000000-0000-0000-0000-00000000d0f1/1.webp', 'Sin azúcar.'),
  ('destacados', '00000000-0000-0000-0000-00000000d0f2', 1, null, null),
  ('destacados', '00000000-0000-0000-0000-00000000d0f3', 0, 'archivado/1.webp', null)$$,
  'Administradora: arma las vitrinas');
select throws_ok($$insert into public.showcase_items (section, product_id) values ('ofertas', '00000000-0000-0000-0000-00000000d0f2')$$,
  '23514', null, 'Sólo hay dos vitrinas: destacados y novedades');
select throws_ok($$insert into public.showcase_items (section, product_id) values ('novedades', '00000000-0000-0000-0000-00000000d0f1')$$,
  '23505', null, 'Un producto va una sola vez en cada vitrina');
select throws_ok($$update public.showcase_items set photo_path = '../otro/../../secreto' where product_id = '00000000-0000-0000-0000-00000000d0f2'$$,
  '23514', null, 'La ruta de la foto no puede salir de la carpeta');
select throws_ok($$update public.showcase_items set photo_path = 'a/../../rest/v1/x' where product_id = '00000000-0000-0000-0000-00000000d0f2'$$,
  '23514', null, 'Un tramo «..» en medio de la ruta tampoco pasa');
select throws_ok($$update public.showcase_items set photo_path = 'a//b.webp' where product_id = '00000000-0000-0000-0000-00000000d0f2'$$,
  '23514', null, 'Sin barras dobles en la ruta');
select throws_ok($$update public.showcase_items set story = repeat('x', 241) where product_id = '00000000-0000-0000-0000-00000000d0f2'$$,
  '23514', null, 'El texto tiene como máximo 240 caracteres');
select is((select count(*)::int from public.showcase_items where product_id::text like '00000000-0000-0000-0000-00000000d0f%'), 3,
  'Administradora: lee las vitrinas');
reset role;

-- ---------- Empleada ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d0e1';
set role authenticated;
select is((select count(*)::int from public.showcase_items), 0, 'Empleada: no ve las vitrinas');
select throws_ok($$insert into public.showcase_items (section, product_id) values ('destacados', '00000000-0000-0000-0000-00000000d0f1')$$,
  '42501', null, 'Empleada: no agrega productos a una vitrina');
update public.showcase_items set story = 'cambiado' where product_id = '00000000-0000-0000-0000-00000000d0f1';
reset role;
select is((select story from public.showcase_items where product_id = '00000000-0000-0000-0000-00000000d0f1'), 'Sin azúcar.',
  'Empleada: no cambia el texto de una vitrina');

-- ---------- Anon (el sitio) ----------
set role anon;
select throws_ok($$select count(*) from public.showcase_items$$, '42501', null, 'Anon: no lee la tabla');
select is((select count(*)::int from public.public_showcase() where product_name like '% test'), 1,
  'Anon: el sitio ve sólo lo que tiene foto y no está archivado');
select is((select brand_name from public.public_showcase() where product_name = 'Leche de almendras test'), 'Pampa Vida test',
  'Anon: el sitio recibe la marca del producto');
select is((select photo_path from public.public_showcase() where product_name = 'Leche de almendras test'),
  '00000000-0000-0000-0000-00000000d0f1/1.webp', 'Anon: el sitio recibe la ruta de la foto');
reset role;

select is((select count(*)::int from information_schema.routine_privileges
  where grantee = 'anon' and routine_schema = 'public' and routine_name = 'public_showcase'), 1,
  'public_showcase es ejecutable sin sesión');

select * from finish();
rollback;
