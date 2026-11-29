-- Tests de 20261129210000_facturacion_servidor.sql: estados de una factura que maneja la función
-- de servidor. Roles: service_role (la función), administradora y anon.
begin;
select plan(17);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000fb0a1', 'admin-arca@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true, role = 'administrator' where id = '00000000-0000-0000-0000-0000000fb0a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.branches (id, name) values ('00000000-0000-0000-0000-0000000fbb01', 'ARCA test');
update public.profiles set branch_id = '00000000-0000-0000-0000-0000000fbb01' where id = '00000000-0000-0000-0000-0000000fb0a1';
insert into public.fiscal_settings (branch_id, enabled, cuit, point_of_sale) values ('00000000-0000-0000-0000-0000000fbb01', true, '20123456786', 3);
insert into public.sales (id, local_id, branch_id, user_id, payment_method, total_amount, status, occurred_at) values
  ('00000000-0000-0000-0000-0000000fb5a1', gen_random_uuid(), '00000000-0000-0000-0000-0000000fbb01', '00000000-0000-0000-0000-0000000fb0a1', 'cash', 1500, 'closed', now()),
  ('00000000-0000-0000-0000-0000000fb5a2', gen_random_uuid(), '00000000-0000-0000-0000-0000000fbb01', '00000000-0000-0000-0000-0000000fb0a1', 'cash', 700, 'closed', now());

create temporary table ids as
  select (select id from public.invoices where sale_id = '00000000-0000-0000-0000-0000000fb5a1') as a,
         (select id from public.invoices where sale_id = '00000000-0000-0000-0000-0000000fb5a2') as b;
grant select on ids to service_role, authenticated;

-- ---------- Administradora: no usa las funciones del servidor ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb0a1';
set role authenticated;
select throws_ok($$select public.arca_mark_authorized((select a from ids), 1, '12345678901234', current_date)$$,
  '42501', null, 'Administradora: no marca una factura como emitida');
select throws_ok($$select public.arca_take_lease('navegador')$$, '42501', null, 'Administradora: no toma la corrida');
select throws_ok($$select count(*) from public.arca_tickets$$, '42501', null, 'Administradora: no lee el ticket de ARCA');
reset role;
set role anon;
select throws_ok($$select count(*) from public.arca_tickets$$, '42501', null, 'Anon: no lee el ticket de ARCA');
reset role;

-- ---------- service_role: la función de servidor ----------
set role service_role;
select is(public.arca_take_lease('corrida-1', 60), true, 'Una corrida toma el turno');
select is(public.arca_take_lease('corrida-2', 60), null, 'Otra corrida no entra mientras dure el turno');
select is(public.arca_take_lease('corrida-1', 60), true, 'La misma corrida lo renueva');
select public.arca_release_lease('corrida-1');
select is(public.arca_take_lease('corrida-2', 60), true, 'Liberado, entra la siguiente');

select is(public.arca_reserve_number((select a from ids), 13), true, 'Reserva el número antes de pedir el CAE');
select is(public.arca_reserve_number((select a from ids), 14), null, 'Un número reservado no se pisa');
select lives_ok($$select public.arca_mark_authorized((select a from ids), 13, '75123456789012', '2026-12-09')$$, 'Guarda el CAE');
select results_eq($$select status, voucher_number, cae, cae_due_date from public.invoices where id = (select a from ids)$$,
  $$values ('authorized'::text, 13::bigint, '75123456789012'::text, '2026-12-09'::date)$$, 'La factura queda emitida con número, CAE y vencimiento');
select throws_ok($$update public.invoices set total_amount = 1 where id = (select a from ids)$$,
  '42501', null, 'Una factura emitida no se cambia, ni desde el servidor');
select throws_ok($$select public.arca_mark_authorized((select a from ids), 13, '75123456789012', '2026-12-09')$$,
  '22023', null, 'Una factura emitida no se vuelve a emitir');

select public.arca_reserve_number((select b from ids), 14);
select public.arca_mark_retry((select b from ids), 'timeout') from generate_series(1, 4);
select results_eq($$select status, attempts, voucher_number from public.invoices where id = (select b from ids)$$,
  $$values ('pending'::text, 4, 14::bigint)$$, 'Cuatro fallas pasajeras: sigue pendiente y conserva el número reservado');
select public.arca_mark_retry((select b from ids), 'timeout');
select is((select status from public.invoices where id = (select b from ids)), 'rejected', 'A la quinta falla queda rechazada para revisar');
reset role;

-- ---------- Un rechazo de ARCA libera el número ----------
update public.invoices set status = 'pending', attempts = 0 where id = (select b from ids);
set role service_role;
select public.arca_mark_rejected((select b from ids), '10016: fecha fuera de rango');
reset role;
select results_eq($$select status, voucher_number, last_error from public.invoices where id = (select b from ids)$$,
  $$values ('rejected'::text, null::bigint, '10016: fecha fuera de rango'::text)$$, 'El rechazo de ARCA deja el número libre y el motivo a la vista');

select * from finish();
rollback;
