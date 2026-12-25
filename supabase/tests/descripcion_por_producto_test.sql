-- Tests de la migración descripcion_por_producto: la descripción es opcional, la escribe
-- Administración y la ve cualquiera en la lista de precios pública.
-- Roles: anon (visitante), empleado activo y administradora.
begin;
select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000da01', 'admin-desc@test'),
  ('00000000-0000-0000-0000-00000000de01', 'emp-desc@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true
  where id in ('00000000-0000-0000-0000-00000000da01', '00000000-0000-0000-0000-00000000de01');
alter table public.profiles enable trigger audit_profiles_access;
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000da01';

insert into public.branches (id, name, created_at) values ('00000000-0000-0000-0000-00000000db01', 'Centro descripción', '1990-01-01T00:00:00Z');
select lives_ok($$insert into public.products (id, name, base_unit, active) values
  ('00000000-0000-0000-0000-00000000dd01', 'Aceite de oliva', 'unit', true)$$, 'un producto se crea sin descripción');
insert into public.product_presentations (id, product_id, name, base_quantity, sale_price) values
  ('00000000-0000-0000-0000-00000000dc01', '00000000-0000-0000-0000-00000000dd01', 'Botella 500 ml', 1, 1000);

-- ---------- Empleado: no la cambia ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000de01';
set role authenticated;
update public.products set description = 'Texto de un empleado' where id = '00000000-0000-0000-0000-00000000dd01';
reset role;
select is((select description from public.products where id = '00000000-0000-0000-0000-00000000dd01'), null, 'un empleado no puede escribir la descripción');

-- ---------- Administradora: la escribe y la saca ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000da01';
set role authenticated;
update public.products set description = 'Primera prensada en frío.' where id = '00000000-0000-0000-0000-00000000dd01';
reset role;
select is((select description from public.products where id = '00000000-0000-0000-0000-00000000dd01'), 'Primera prensada en frío.', 'Administración escribe la descripción');

-- ---------- Visitante: la ve, pero no la cambia ----------
set request.jwt.claim.sub = '';
set role anon;
select is((select description from public.public_price_list('00000000-0000-0000-0000-00000000db01') where product_id = '00000000-0000-0000-0000-00000000dd01'),
  'Primera prensada en frío.', 'la lista de precios pública devuelve la descripción');
select throws_ok($$update public.products set description = 'x'$$, '42501', null, 'un visitante no puede cambiarla');
reset role;
select is(has_function_privilege('anon', 'public.public_price_list(uuid)', 'execute'), true, 'anon sigue ejecutando la lista de precios después de recrearla');

-- ---------- Límites ----------
select throws_ok($$update public.products set description = '   ' where id = '00000000-0000-0000-0000-00000000dd01'$$,
  '23514', null, 'una descripción en blanco se rechaza: sin descripción es nula');
select throws_ok($$update public.products set description = repeat('a', 2001) where id = '00000000-0000-0000-0000-00000000dd01'$$,
  '23514', null, 'más de 2000 caracteres se rechaza');
select lives_ok($$update public.products set description = null where id = '00000000-0000-0000-0000-00000000dd01'$$, 'la descripción se puede sacar');

select * from finish();
rollback;
