-- Tests de 20261129180000_vitrina_tope_de_ocho.sql: la base no deja más de 8 productos por
-- vitrina, ni al agregar ni al mover uno de una vitrina a la otra. Rol: administradora (la única
-- que escribe en showcase_items).
begin;
select plan(5);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000d8a1', 'admin-tope@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true, role = 'administrator' where id = '00000000-0000-0000-0000-00000000d8a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.products (id, name, base_unit)
select ('00000000-0000-0000-0000-0000000d80' || lpad(n::text, 2, '0'))::uuid, 'Tope test ' || n, 'unit'
from generate_series(1, 10) n;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d8a1';
set role authenticated;

delete from public.showcase_items;

select lives_ok($$insert into public.showcase_items (section, product_id, position)
  select 'destacados', ('00000000-0000-0000-0000-0000000d80' || lpad(n::text, 2, '0'))::uuid, n
  from generate_series(1, 8) n$$,
  'Administradora: carga 8 productos en una vitrina');

select throws_ok($$insert into public.showcase_items (section, product_id) values ('destacados', '00000000-0000-0000-0000-0000000d8009')$$,
  '23514', 'La vitrina destacados ya tiene 8 productos: sacá uno antes de agregar otro.',
  'El noveno de una vitrina se rechaza');

insert into public.showcase_items (section, product_id) values ('novedades', '00000000-0000-0000-0000-0000000d8009');
select throws_ok($$update public.showcase_items set section = 'destacados' where product_id = '00000000-0000-0000-0000-0000000d8009'$$,
  '23514', null, 'Mover uno a una vitrina llena también se rechaza');

select lives_ok($$update public.showcase_items set position = 0, story = 'Cambio de orden' where product_id = '00000000-0000-0000-0000-0000000d8001'$$,
  'Reordenar o cambiar el texto en una vitrina llena sigue andando');

delete from public.showcase_items where product_id = '00000000-0000-0000-0000-0000000d8001';
select lives_ok($$insert into public.showcase_items (section, product_id) values ('destacados', '00000000-0000-0000-0000-0000000d8010')$$,
  'Sacando uno, vuelve a entrar otro');
reset role;

select * from finish();
rollback;
