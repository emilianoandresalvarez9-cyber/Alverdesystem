-- Tests de 20261130100000_auditoria_base_de_datos.sql.
-- Roles: administradora (precios, balanza, rubros) y empleada (vende y fracciona).
BEGIN;
SELECT plan(14);

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-00000000a501', 'admin-aud@test'),
  ('00000000-0000-0000-0000-00000000a502', 'emp-aud@test');
alter table public.profiles disable trigger audit_profiles_access;
update public.profiles set active = true where id in ('00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000a502');
update public.profiles set role = 'administrator' where id = '00000000-0000-0000-0000-00000000a501';
alter table public.profiles enable trigger audit_profiles_access;

INSERT INTO public.branches (id, name) VALUES ('00000000-0000-0000-0000-00000000b501', 'Sucursal AUD');
UPDATE public.profiles SET branch_id = '00000000-0000-0000-0000-00000000b501'
  WHERE id IN ('00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000a502');
INSERT INTO public.registers (id, branch_id, name) VALUES ('00000000-0000-0000-0000-00000000c501', '00000000-0000-0000-0000-00000000b501', 'Caja AUD');
INSERT INTO public.cash_shifts (id, register_id, user_id) VALUES
  ('00000000-0000-0000-0000-00000000d501', '00000000-0000-0000-0000-00000000c501', '00000000-0000-0000-0000-00000000a502');

-- ---------- 1. Vencimiento de bolsa abierta en hora argentina ----------
SELECT is(public.effective_expiry_date(null, '2026-11-30 01:30:00+00', 1), '2026-11-30'::date,
  'Bolsa abierta el 29/11 a las 22:30 (hora argentina) con 1 día de vida vence el 30/11');
SELECT is(public.effective_expiry_date(null, '2026-11-29 15:00:00+00', 1), '2026-11-30'::date,
  'Abierta al mediodía, mismo resultado');

-- ---------- Datos de precios ----------
INSERT INTO public.categories (id, name) VALUES ('00000000-0000-0000-0000-00000000e5a1', 'Almacén AUD');
INSERT INTO public.categories (id, name, parent_id) VALUES
  ('00000000-0000-0000-0000-00000000e5a2', 'Harinas AUD', '00000000-0000-0000-0000-00000000e5a1'),
  ('00000000-0000-0000-0000-00000000e5a3', 'Integrales AUD', '00000000-0000-0000-0000-00000000e5a2');
INSERT INTO public.products (id, name, base_unit, category_id) VALUES
  ('00000000-0000-0000-0000-00000000e501', 'Caramelo AUD', 'unit', '00000000-0000-0000-0000-00000000e5a1'),
  ('00000000-0000-0000-0000-00000000e502', 'Harina AUD', 'unit', '00000000-0000-0000-0000-00000000e5a2'),
  ('00000000-0000-0000-0000-00000000e503', 'Sin precio AUD', 'unit', '00000000-0000-0000-0000-00000000e5a1'),
  ('00000000-0000-0000-0000-00000000e504', 'Nuez AUD', 'gram', null);
INSERT INTO public.product_presentations (id, product_id, name, base_quantity, sale_price, sold_by_weight) VALUES
  ('00000000-0000-0000-0000-00000000f501', '00000000-0000-0000-0000-00000000e501', 'Unidad', 1, 30, false),
  ('00000000-0000-0000-0000-00000000f502', '00000000-0000-0000-0000-00000000e502', 'Paquete', 1, 1000, false),
  ('00000000-0000-0000-0000-00000000f503', '00000000-0000-0000-0000-00000000e503', 'Unidad', 1, 0, false),
  ('00000000-0000-0000-0000-00000000f504', '00000000-0000-0000-0000-00000000e504', 'Bolsa 500 g', 500, 2000, false);
INSERT INTO public.branch_prices (branch_id, presentation_id, sale_price) VALUES
  ('00000000-0000-0000-0000-00000000b501', '00000000-0000-0000-0000-00000000f504', 2200);

SET request.jwt.claim.sub = '00000000-0000-0000-0000-00000000a501';
SET role authenticated;

-- ---------- 2. Precios masivos ----------
CREATE TEMP TABLE vista AS
SELECT presentation_id, new_price FROM public.bulk_update_prices(-10, 'category', '00000000-0000-0000-0000-00000000e5a1', false, 100, null);
SELECT is((SELECT new_price FROM vista WHERE presentation_id = '00000000-0000-0000-0000-00000000f501'), 27.00::numeric,
  '−10 % sobre $30 con redondeo de $100 baja a $27 en vez de subir a $100');
SELECT ok(NOT EXISTS (SELECT 1 FROM vista WHERE presentation_id = '00000000-0000-0000-0000-00000000f503'),
  'Un producto sin precio ($0) no recibe precio');
SELECT ok(EXISTS (SELECT 1 FROM vista WHERE presentation_id = '00000000-0000-0000-0000-00000000f502'),
  'Por rubro incluye los productos de sus subrubros');

-- ---------- 3. Balanza: el precio por sucursal pasa a gramo ----------
SELECT lives_ok($$ SELECT public.set_presentation_scale('00000000-0000-0000-0000-00000000f504', true, 4000, true) $$,
  'Convierte la bolsa de 500 g a balanza a $4.000/kg');
RESET role;
SELECT is((SELECT sale_price FROM public.branch_prices WHERE presentation_id = '00000000-0000-0000-0000-00000000f504'), 4.40::numeric,
  'El precio de la sucursal ($2.200 la bolsa) queda en $4,40 el gramo ($4.400/kg)');

-- ---------- 7. Unidad base bloqueada con balanza ----------
SET role authenticated;
SELECT throws_ok($$ UPDATE public.products SET base_unit = 'unit' WHERE id = '00000000-0000-0000-0000-00000000e504' $$,
  '23514', NULL, 'No se cambia la unidad de un producto con balanza');
SELECT lives_ok($$ UPDATE public.products SET base_unit = 'gram' WHERE id = '00000000-0000-0000-0000-00000000e501' $$,
  'Un producto sin balanza, stock ni ventas sí puede cambiar de unidad');

-- ---------- 4. Unir rubros sin ciclos ----------
SELECT throws_ok($$ SELECT public.merge_classifier('category', '00000000-0000-0000-0000-00000000e5a1', '00000000-0000-0000-0000-00000000e5a3') $$,
  '22023', NULL, 'No se une un rubro dentro de un nieto suyo');
RESET role;

-- ---------- 6. La venta descuenta primero de la bolsa abierta ----------
INSERT INTO public.products (id, name, base_unit) VALUES ('00000000-0000-0000-0000-00000000e505', 'Almendra AUD', 'gram');
INSERT INTO public.product_presentations (id, product_id, name, base_quantity, sale_price, sold_by_weight) VALUES
  ('00000000-0000-0000-0000-00000000f505', '00000000-0000-0000-0000-00000000e505', 'Granel', 1, 20, true),
  ('00000000-0000-0000-0000-00000000f506', '00000000-0000-0000-0000-00000000e505', 'Bolsita 250 g', 250, 5500, false);
INSERT INTO public.stock_lots (id, presentation_id, initial_quantity, current_quantity, purchase_cost, opened_at, manufacturer_expiry_date, status, branch_id) VALUES
  ('00000000-0000-0000-0000-000000001501', '00000000-0000-0000-0000-00000000f505', 1000, 1000, 10, now(), '2027-03-01', 'open', '00000000-0000-0000-0000-00000000b501'),
  ('00000000-0000-0000-0000-000000001502', '00000000-0000-0000-0000-00000000f505', 1000, 1000, 10, null, '2027-01-01', 'open', '00000000-0000-0000-0000-00000000b501');

SET request.jwt.claim.sub = '00000000-0000-0000-0000-00000000a502';
SET role authenticated;
SELECT ok(public.process_offline_sale(jsonb_build_object('localId', gen_random_uuid(), 'deviceId', gen_random_uuid(), 'kind', 'sale',
  'payload', jsonb_build_object('shiftId', '00000000-0000-0000-0000-00000000d501', 'paymentMethod', 'cash',
  'items', jsonb_build_array(jsonb_build_object('presentationId', '00000000-0000-0000-0000-00000000f505', 'quantity', 200, 'unitPrice', 20))))),
  'Empleada vende 200 g de granel');
RESET role;
SELECT is((SELECT current_quantity FROM public.stock_lots WHERE id = '00000000-0000-0000-0000-000000001501'), 800.000::numeric,
  'RF-12: se descuenta de la bolsa abierta aunque la cerrada venza antes');

-- ---------- 5. Fraccionar con «Se terminó» después de una venta ----------
-- La pantalla vio 800 g: 2 bolsitas de 250 g y quedaron 200 g pesados, merma 100 g.
-- Antes de enviar, se vendieron 30 g: la base ve 770 g.
UPDATE public.stock_lots SET current_quantity = 770 WHERE id = '00000000-0000-0000-0000-000000001501';
SET role authenticated;
SELECT lives_ok($$ SELECT public.fraction_stock('00000000-0000-0000-0000-000000001501', '00000000-0000-0000-0000-00000000f506',
  2, 500, 100, 200, 'closed') $$, 'El fraccionamiento con la bolsa terminada no se rechaza por la venta intermedia');
RESET role;
SELECT is((SELECT -quantity FROM public.stock_movements WHERE lot_id = '00000000-0000-0000-0000-000000001501' AND kind = 'waste'), 70.000::numeric,
  'La merma la calcula la base: 770 − 500 − 200 = 70 g');

SELECT * FROM finish();
ROLLBACK;
