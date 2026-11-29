-- Tests de 20261129200000_facturacion_base.sql (facturación ARCA, etapa 1).
-- Roles: administradora, empleada de la sucursal que factura, empleada de otra sucursal y anon.
begin;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000fa0a1', 'admin-fact@test'),
  ('00000000-0000-0000-0000-0000000fa0e1', 'emp-fact@test'),
  ('00000000-0000-0000-0000-0000000fa0e2', 'emp-otra-fact@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true where id::text like '00000000-0000-0000-0000-0000000fa0%';
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-0000000fa0a1';
alter table public.profiles enable trigger audit_profiles_access;

insert into public.branches (id, name) values
  ('00000000-0000-0000-0000-0000000fab01', 'Factura test'),
  ('00000000-0000-0000-0000-0000000fab02', 'No factura test');
update public.profiles set branch_id = '00000000-0000-0000-0000-0000000fab01'
  where id in ('00000000-0000-0000-0000-0000000fa0a1', '00000000-0000-0000-0000-0000000fa0e1');
update public.profiles set branch_id = '00000000-0000-0000-0000-0000000fab02' where id = '00000000-0000-0000-0000-0000000fa0e2';

insert into public.products (id, name, base_unit) values ('00000000-0000-0000-0000-0000000faf01', 'Producto factura test', 'unit');
insert into public.product_presentations (id, product_id, name, base_quantity, sale_price)
  values ('00000000-0000-0000-0000-0000000fac01', '00000000-0000-0000-0000-0000000faf01', 'Unidad', 1, 1200);

create temporary table venta_fact (payload jsonb);
insert into venta_fact values (jsonb_build_object('paymentMethod', 'cash',
  'items', jsonb_build_array(jsonb_build_object('presentationId', '00000000-0000-0000-0000-0000000fac01', 'quantity', 2, 'unitPrice', 1200))));
grant select on venta_fact to authenticated;

-- ---------- Empleada: no ve ni toca la configuración fiscal ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0e1';
set role authenticated;
select is((select count(*)::int from public.fiscal_settings), 0, 'Empleada: no ve la configuración fiscal');
select throws_ok($$insert into public.fiscal_settings (branch_id, enabled, cuit, point_of_sale) values ('00000000-0000-0000-0000-0000000fab01', true, '20123456786', 3)$$,
  '42501', null, 'Empleada: no activa la facturación');
reset role;

-- ---------- Administradora: configura la sucursal ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0a1';
set role authenticated;
select throws_ok($$insert into public.fiscal_settings (branch_id, enabled) values ('00000000-0000-0000-0000-0000000fab01', true)$$,
  '23514', null, 'No se activa la facturación sin CUIT ni punto de venta');
select throws_ok($$insert into public.fiscal_settings (branch_id, cuit) values ('00000000-0000-0000-0000-0000000fab01', '20-12345678-6')$$,
  '23514', null, 'El CUIT va con 11 números, sin guiones');
select lives_ok($$insert into public.fiscal_settings (branch_id, enabled, cuit, tax_condition, point_of_sale) values ('00000000-0000-0000-0000-0000000fab01', true, '20123456786', 'monotributo', 3)$$,
  'Administradora: activa la facturación de su sucursal');
reset role;
select ok(exists (select 1 from public.audit_history where entity = 'fiscal_settings' and field = 'cuit' and new_value = to_jsonb('20123456786'::text)),
  'El cambio de configuración fiscal queda en el historial');

-- ---------- Ventas ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0e1';
set role authenticated;
select ok(public.process_offline_sale(jsonb_build_object('localId', '00000000-0000-0000-0000-0000000fa5a1', 'deviceId', gen_random_uuid(), 'kind', 'sale',
  'payload', (select payload from venta_fact))), 'Empleada: vende en la sucursal que factura');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0e2';
select ok(public.process_offline_sale(jsonb_build_object('localId', '00000000-0000-0000-0000-0000000fa5a2', 'deviceId', gen_random_uuid(), 'kind', 'sale',
  'payload', (select payload from venta_fact))), 'Otra empleada: vende en la sucursal que no factura');
reset role;

select results_eq($$select i.status, i.voucher_type::int, i.point_of_sale, i.total_amount, i.environment
  from public.invoices i join public.sales s on s.id = i.sale_id where s.local_id = '00000000-0000-0000-0000-0000000fa5a1'$$,
  $$values ('pending'::text, 11, 3, 2400.00::numeric(12,2), 'homologacion'::text)$$,
  'La venta deja su Factura C pendiente, por el total de la venta, en homologación');
select is((select count(*)::int from public.invoices i join public.sales s on s.id = i.sale_id where s.local_id = '00000000-0000-0000-0000-0000000fa5a2'), 0,
  'En una sucursal que no factura, la venta no deja factura');

-- ---------- Lectura y escritura de facturas ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0e1';
set role authenticated;
select is((select count(*)::int from public.invoices where branch_id = '00000000-0000-0000-0000-0000000fab01'), 1, 'Empleada: ve las facturas de su sucursal');
select throws_ok($$update public.invoices set status = 'authorized' where branch_id = '00000000-0000-0000-0000-0000000fab01'$$,
  '42501', null, 'Empleada: no escribe facturas');
select throws_ok($$select public.retry_invoice((select id from public.invoices limit 1))$$,
  '42501', null, 'Empleada: no reenvía facturas');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0e2';
select is((select count(*)::int from public.invoices where branch_id = '00000000-0000-0000-0000-0000000fab01'), 0, 'Empleada de otra sucursal: no ve esas facturas');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0a1';
select throws_ok($$insert into public.invoices (sale_id, branch_id, environment, voucher_type, point_of_sale, total_amount)
  select id, branch_id, 'produccion', 11, 3, 1 from public.sales where local_id = '00000000-0000-0000-0000-0000000fa5a2'$$,
  '42501', null, 'Administradora: tampoco crea facturas desde el navegador');
reset role;

set role anon;
select throws_ok($$select count(*) from public.invoices$$, '42501', null, 'Anon: no lee facturas');
reset role;

-- ---------- Reenviar una rechazada ----------
update public.invoices set status = 'rejected', attempts = 3, last_error = 'Punto de venta inexistente'
  where sale_id = (select id from public.sales where local_id = '00000000-0000-0000-0000-0000000fa5a1');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0a1';
set role authenticated;
select lives_ok($$select public.retry_invoice((select i.id from public.invoices i join public.sales s on s.id = i.sale_id where s.local_id = '00000000-0000-0000-0000-0000000fa5a1'))$$,
  'Administradora: reenvía una factura rechazada');
select throws_ok($$select public.retry_invoice((select i.id from public.invoices i join public.sales s on s.id = i.sale_id where s.local_id = '00000000-0000-0000-0000-0000000fa5a1'))$$,
  '22023', null, 'Una factura pendiente no se reenvía');
reset role;
select results_eq($$select i.status, i.attempts, i.last_error from public.invoices i join public.sales s on s.id = i.sale_id where s.local_id = '00000000-0000-0000-0000-0000000fa5a1'$$,
  $$values ('pending'::text, 0, null::text)$$, 'La reenviada vuelve a la cola, sin intentos ni error');

-- ---------- Anular la venta con la factura pendiente ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fa0a1';
set role authenticated;
update public.sales set status = 'voided' where local_id = '00000000-0000-0000-0000-0000000fa5a1';
reset role;
select is((select i.status from public.invoices i join public.sales s on s.id = i.sale_id where s.local_id = '00000000-0000-0000-0000-0000000fa5a1'), 'cancelled',
  'Anular la venta con la factura pendiente la cancela');

select * from finish();
rollback;
