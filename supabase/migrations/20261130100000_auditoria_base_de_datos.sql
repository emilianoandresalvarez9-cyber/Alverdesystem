-- Arreglos de la auditoría a fondo del 30/11 (base de datos).
--
-- 1. effective_expiry_date: el vencimiento de una bolsa abierta se contaba desde la fecha en UTC.
--    Una bolsa abierta después de las 21 (hora argentina) ganaba un día.
-- 2. bulk_update_prices:
--    - Un precio que al redondear quedaba en 0 subía al mínimo del redondeo (−5 % sobre $30
--      con redondeo de $100 daba $100). Ahora usa el precio sin redondear.
--    - Los productos sin precio ($0) quedan fuera.
--    - Por rubro incluye los subrubros, como los multiplicadores.
-- 3. set_presentation_scale: al convertir una presentación fija a balanza, los precios por
--    sucursal quedaban por bolsa (unas 1000 veces más caros por gramo). Ahora se pasan a gramo.
-- 4. merge_classifier: impide unir un rubro dentro de cualquier descendiente, no sólo de un
--    hijo directo, para que no quede un ciclo.
-- 5. fraction_stock: con «Se terminó», la merma la calcula la base. Si se vendió algo de la
--    bolsa antes de sincronizar, el fraccionamiento ya no se rechaza para siempre.
-- 6. process_offline_sale: la venta descuenta primero de la bolsa ya abierta (RF-12). Como todo
--    lote nace con status 'open', ese orden no hacía nada y se tomaba de una bolsa cerrada.
-- 7. products: no se puede cambiar la unidad base de un producto con balanza, lotes o ventas.

CREATE OR REPLACE FUNCTION public.effective_expiry_date(manufacturer_expiry date, opened_at_value timestamp with time zone, shelf_life_days integer)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select least(
    coalesce(manufacturer_expiry, 'infinity'::date),
    coalesce(((opened_at_value at time zone 'America/Argentina/Buenos_Aires')::date + shelf_life_days), 'infinity'::date)
  )
$function$
;

CREATE OR REPLACE FUNCTION public.bulk_update_prices(p_percent numeric, p_scope text DEFAULT 'all'::text, p_scope_id uuid DEFAULT NULL::uuid, p_apply boolean DEFAULT false, p_round_to numeric DEFAULT 100, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(batch_id uuid, presentation_id uuid, product_id uuid, product_name text, presentation_name text, old_price numeric, new_price numeric, sold_by_weight boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_batch uuid;
  v_factor numeric;
  v_count integer;
  v_kg_round numeric;
begin
  if not public.is_administrator() then
    raise exception 'Solo la administradora puede actualizar precios en bloque.' using errcode = '42501';
  end if;
  if p_percent is null or p_percent = 0 or p_percent <= -100 then
    raise exception 'El porcentaje tiene que ser distinto de cero y mayor que -100.' using errcode = '22023';
  end if;
  if p_scope not in ('all', 'brand', 'category', 'supplier') then
    raise exception 'Alcance inválido: %', p_scope using errcode = '22023';
  end if;
  if p_scope <> 'all' and p_scope_id is null then
    raise exception 'Falta indicar la marca, el rubro o el proveedor.' using errcode = '22023';
  end if;
  if p_branch_id is not null and not exists (select 1 from public.branches where id = p_branch_id and archived_at is null) then
    raise exception 'La sucursal no existe o está archivada.' using errcode = 'P0002';
  end if;
  if p_round_to is not null and p_round_to <= 0 then
    raise exception 'El redondeo tiene que ser mayor que cero.' using errcode = '22023';
  end if;

  v_factor := 1 + p_percent / 100;
  -- Balanza (ADR-001): el precio se guarda por gramo y se redondea el precio POR KILO, a múltiplo
  -- de $10 como mínimo, así el precio por gramo queda exacto con dos decimales.
  v_kg_round := case when p_round_to is null then 10 else greatest(10, ceil(p_round_to / 10) * 10) end;

  drop table if exists _price_changes;
  create temp table _price_changes on commit drop as
  select
    pp.id as presentation_id,
    pr.id as product_id,
    pr.name as product_name,
    pp.name as presentation_name,
    coalesce(bp.sale_price, pp.sale_price) as old_price,
    case
      when pp.sold_by_weight then
        coalesce(nullif(round(coalesce(bp.sale_price, pp.sale_price) * 1000 * v_factor / v_kg_round) * v_kg_round, 0),
          round(coalesce(bp.sale_price, pp.sale_price) * 1000 * v_factor / 10) * 10) / 1000
      when p_round_to is null then round(coalesce(bp.sale_price, pp.sale_price) * v_factor, 2)
      else coalesce(nullif(round(coalesce(bp.sale_price, pp.sale_price) * v_factor / p_round_to) * p_round_to, 0),
        round(coalesce(bp.sale_price, pp.sale_price) * v_factor, 2))
    end as new_price,
    pp.sold_by_weight
  from public.product_presentations pp
  join public.products pr on pr.id = pp.product_id
  left join public.branch_prices bp on bp.presentation_id = pp.id and bp.branch_id = p_branch_id
  where pp.active
    and pr.active
    -- Sin precio cargado no hay nada que aumentar ni bajar.
    and coalesce(bp.sale_price, pp.sale_price) > 0
    and (
      p_scope = 'all'
      or (p_scope = 'brand' and pr.brand_id = p_scope_id)
      or (p_scope = 'category' and pr.category_id in (
        with recursive rubro(id) as (
          select p_scope_id
          union
          select c.id from public.categories c join rubro on c.parent_id = rubro.id
        )
        select id from rubro
      ))
      or (p_scope = 'supplier' and exists (
        select 1 from public.supplier_products sp
        where sp.product_id = pr.id and sp.supplier_id = p_scope_id
      ))
    );

  delete from _price_changes c where c.new_price = c.old_price;

  if p_apply then
    select count(*) into v_count from _price_changes;
    insert into public.price_update_batches (created_by, percent, scope, scope_id, round_to, changed_count, branch_id)
    values (auth.uid(), p_percent, p_scope, p_scope_id, p_round_to, v_count, p_branch_id)
    returning id into v_batch;

    -- El trigger del historial lee este ajuste para etiquetar cada fila con el lote.
    perform set_config('alverde.price_batch', v_batch::text, true);

    if p_branch_id is null then
      -- Precio base: no toca los precios propios de cada sucursal (RF-69).
      update public.product_presentations pp
         set sale_price = c.new_price,
             updated_at = now()
        from _price_changes c
       where pp.id = c.presentation_id;
    else
      insert into public.branch_prices (branch_id, presentation_id, sale_price, updated_by)
      select p_branch_id, c.presentation_id, c.new_price, auth.uid() from _price_changes c
      -- por nombre de restricción: presentation_id también es columna de salida de la función
      on conflict on constraint branch_prices_pkey do update
        set sale_price = excluded.sale_price, updated_by = excluded.updated_by, updated_at = now();
    end if;

    perform set_config('alverde.price_batch', '', true);
  end if;

  return query
  select v_batch, c.presentation_id, c.product_id, c.product_name, c.presentation_name, c.old_price, c.new_price, c.sold_by_weight
  from _price_changes c
  order by c.product_name, c.presentation_name;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.merge_classifier(p_kind text, p_from_id uuid, p_into_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_moved integer := 0;
  v_more integer := 0;
begin
  if not public.is_administrator() then
    raise exception 'Solo la administradora puede unir marcas, rubros o etiquetas.' using errcode = '42501';
  end if;
  if p_kind not in ('brand', 'category', 'label') then
    raise exception 'Tipo inválido: %', p_kind using errcode = '22023';
  end if;
  if p_from_id is null or p_into_id is null or p_from_id = p_into_id then
    raise exception 'Elegí dos elementos distintos para unir.' using errcode = '22023';
  end if;

  if p_kind = 'brand' then
    if not exists (select 1 from public.brands where id = p_into_id and archived_at is null) then
      raise exception 'La marca de destino no existe o está archivada.' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.brands where id = p_from_id) then
      raise exception 'La marca a unir no existe.' using errcode = 'P0002';
    end if;
    update public.products set brand_id = p_into_id, updated_at = now() where brand_id = p_from_id;
    get diagnostics v_moved = row_count;
    update public.brands set archived_at = now() where id = p_from_id and archived_at is null;

  elsif p_kind = 'category' then
    if not exists (select 1 from public.categories where id = p_into_id and archived_at is null) then
      raise exception 'El rubro de destino no existe o está archivado.' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.categories where id = p_from_id) then
      raise exception 'El rubro a unir no existe.' using errcode = 'P0002';
    end if;
    if exists (
      with recursive ancestro(id) as (
        select parent_id from public.categories where id = p_into_id
        union
        select c.parent_id from public.categories c join ancestro a on c.id = a.id where c.parent_id is not null
      )
      select 1 from ancestro where id = p_from_id
    ) then
      raise exception 'No se puede unir un rubro dentro de uno de sus subrubros.' using errcode = '22023';
    end if;
    update public.products set category_id = p_into_id, updated_at = now() where category_id = p_from_id;
    get diagnostics v_moved = row_count;
    -- Los subrubros del rubro unido pasan a colgar del destino.
    update public.categories set parent_id = p_into_id where parent_id = p_from_id and id <> p_into_id;
    -- El multiplicador por rubro del destino manda; el del origen se descarta.
    delete from public.category_price_multipliers where category_id = p_from_id;
    update public.categories set archived_at = now() where id = p_from_id and archived_at is null;

  else
    if not exists (select 1 from public.labels where id = p_into_id and archived_at is null) then
      raise exception 'La etiqueta de destino no existe o está archivada.' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.labels where id = p_from_id) then
      raise exception 'La etiqueta a unir no existe.' using errcode = 'P0002';
    end if;
    insert into public.product_labels (product_id, label_id)
    select product_id, p_into_id from public.product_labels where label_id = p_from_id
    on conflict do nothing;
    get diagnostics v_moved = row_count;
    delete from public.product_labels where label_id = p_from_id;
    get diagnostics v_more = row_count;
    v_moved := v_more; -- productos que tenían la etiqueta unida (con o sin duplicado)
    update public.labels set archived_at = now() where id = p_from_id and archived_at is null;
  end if;

  return v_moved;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fraction_stock(p_origin_lot_id uuid, p_target_presentation_id uuid, p_packets_num numeric, p_grams_needed numeric, p_merma numeric, p_new_origin_quantity numeric, p_origin_lot_status stock_lot_status)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role := public.current_app_role();
  v_origin_product_id uuid;
  v_origin_supplier_id uuid;
  v_origin_cost numeric;
  v_origin_base_quantity numeric;
  v_origin_sold_by_weight boolean;
  v_origin_received_at timestamptz;
  v_origin_expiry date;
  v_origin_opened_at timestamptz;
  v_origin_quantity numeric(14,3);
  v_origin_status public.stock_lot_status;
  v_origin_branch_id uuid;
  v_target_product_id uuid;
  v_target_base_quantity numeric;
  v_target_sold_by_weight boolean;
  v_target_cost numeric;
  v_target_lot_id uuid;
  v_grams_needed numeric(14,3);
  v_theoretical_remaining numeric(14,3);
  v_real_remaining numeric(14,3);
  v_merma numeric(14,3);
BEGIN
  IF v_user_id IS NULL OR v_role IS NULL OR v_role NOT IN ('administrator', 'employee') THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_packets_num IS NULL OR p_packets_num::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_packets_num <= 0 OR p_packets_num <> trunc(p_packets_num) THEN
    RAISE EXCEPTION 'La cantidad de paquetes debe ser un entero mayor que cero.' USING ERRCODE = '22023';
  END IF;
  IF p_grams_needed::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_merma::text IN ('NaN', 'Infinity', '-Infinity')
     OR (p_new_origin_quantity IS NOT NULL AND p_new_origin_quantity::text IN ('NaN', 'Infinity', '-Infinity')) THEN
    RAISE EXCEPTION 'Las cantidades del fraccionamiento deben ser finitas.' USING ERRCODE = '22023';
  END IF;
  IF p_origin_lot_status IS NULL THEN
    RAISE EXCEPTION 'Debe indicar si la bolsa de origen queda abierta o terminada.' USING ERRCODE = '22023';
  END IF;

  SELECT pp.product_id, sl.supplier_id, sl.purchase_cost, pp.base_quantity,
         pp.sold_by_weight, sl.received_at, sl.manufacturer_expiry_date,
         coalesce(sl.opened_at, now()), sl.current_quantity, sl.status, sl.branch_id
    INTO v_origin_product_id, v_origin_supplier_id, v_origin_cost,
         v_origin_base_quantity, v_origin_sold_by_weight, v_origin_received_at,
         v_origin_expiry, v_origin_opened_at, v_origin_quantity, v_origin_status, v_origin_branch_id
  FROM public.stock_lots sl
  JOIN public.product_presentations pp ON pp.id = sl.presentation_id
  WHERE sl.id = p_origin_lot_id
  FOR UPDATE OF sl;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lote origen no encontrado.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.assert_lot_branch_access(p_origin_lot_id);
  IF v_origin_status <> 'open' OR v_origin_quantity <= 0 OR NOT v_origin_sold_by_weight THEN
    RAISE EXCEPTION 'El lote de origen debe ser un lote de granel abierto con stock disponible.' USING ERRCODE = '22023';
  END IF;

  SELECT pp.product_id, pp.base_quantity, pp.sold_by_weight
    INTO v_target_product_id, v_target_base_quantity, v_target_sold_by_weight
  FROM public.product_presentations pp
  JOIN public.products p ON p.id = pp.product_id
  WHERE pp.id = p_target_presentation_id AND pp.active AND p.active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Presentación destino inexistente o inactiva.' USING ERRCODE = 'P0002';
  END IF;
  IF v_target_product_id IS DISTINCT FROM v_origin_product_id THEN
    RAISE EXCEPTION 'El destino debe ser otra presentación del mismo producto.' USING ERRCODE = '22023';
  END IF;
  IF v_target_sold_by_weight THEN
    RAISE EXCEPTION 'La presentación destino debe venderse por unidad.' USING ERRCODE = '22023';
  END IF;

  v_grams_needed := round(p_packets_num * v_target_base_quantity, 3);
  IF p_grams_needed IS DISTINCT FROM v_grams_needed THEN
    RAISE EXCEPTION 'La cantidad a descontar no coincide con el peso de las presentaciones generadas.' USING ERRCODE = '22023';
  END IF;
  v_theoretical_remaining := round(v_origin_quantity - v_grams_needed, 3);
  IF v_theoretical_remaining < 0 THEN
    RAISE EXCEPTION 'Stock insuficiente en el lote de origen.' USING ERRCODE = '22023';
  END IF;
  IF p_origin_lot_status = 'open' AND v_theoretical_remaining = 0 THEN
    RAISE EXCEPTION 'Si no queda remanente, debe marcar la bolsa como terminada.' USING ERRCODE = '22023';
  END IF;

  IF p_origin_lot_status = 'open' THEN
    IF p_merma IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'El remanente o la merma no coinciden con los valores calculados.' USING ERRCODE = '22023';
    END IF;
    v_real_remaining := v_theoretical_remaining;
    v_merma := 0;
  ELSE
    v_real_remaining := p_new_origin_quantity;
    IF v_real_remaining IS NULL OR v_real_remaining < 0 OR v_real_remaining > v_theoretical_remaining THEN
      RAISE EXCEPTION 'El remanente real debe estar entre cero y el remanente teórico.' USING ERRCODE = '22023';
    END IF;
    -- La merma la calcula la base con el stock de este momento: si entre lo que vio la pantalla y
    -- el envío se vendió algo de la bolsa, la merma que mandó el equipo ya no coincide, y antes se
    -- rechazaba para siempre. La cantidad que manda es la pesada en la balanza.
    v_merma := round(v_theoretical_remaining - v_real_remaining, 3);
    IF p_merma IS NULL OR p_merma < 0 THEN
      RAISE EXCEPTION 'La merma no puede ser negativa.' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_target_cost := round(
    (v_origin_cost / CASE WHEN v_origin_sold_by_weight THEN 1 ELSE v_origin_base_quantity END)
    * CASE WHEN v_target_sold_by_weight THEN 1 ELSE v_target_base_quantity END,
    2
  );

  INSERT INTO public.stock_movements (
    local_id, kind, product_id, lot_id, quantity, reason, user_id, occurred_at
  ) VALUES (
    gen_random_uuid(), 'portioning', v_origin_product_id, p_origin_lot_id,
    -v_grams_needed, 'Fraccionamiento: ' || p_packets_num || ' unidades', v_user_id, now()
  );

  IF v_merma > 0 THEN
    INSERT INTO public.stock_movements (
      local_id, kind, product_id, lot_id, quantity, reason, user_id, occurred_at
    ) VALUES (
      gen_random_uuid(), 'waste', v_origin_product_id, p_origin_lot_id, -v_merma,
      'Merma por cierre de bolsa en fraccionamiento', v_user_id, now()
    );
  END IF;

  INSERT INTO public.stock_lots (
    presentation_id, supplier_id, initial_quantity, current_quantity, purchase_cost,
    received_at, manufacturer_expiry_date, opened_at, portioned_at, status, branch_id
  ) VALUES (
    p_target_presentation_id, v_origin_supplier_id, p_packets_num, p_packets_num,
    v_target_cost, v_origin_received_at, v_origin_expiry, now(), now(), 'open', v_origin_branch_id
  ) RETURNING id INTO v_target_lot_id;

  INSERT INTO public.stock_movements (
    local_id, kind, product_id, lot_id, quantity, reason, user_id, occurred_at
  ) VALUES (
    gen_random_uuid(), 'portioning', v_origin_product_id, v_target_lot_id, p_packets_num,
    'Alta por fraccionamiento desde lote origen', v_user_id, now()
  );

  UPDATE public.stock_lots
  SET current_quantity = v_real_remaining,
      status = p_origin_lot_status,
      opened_at = v_origin_opened_at
  WHERE id = p_origin_lot_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.process_offline_sale(payload jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_local_id uuid := nullif(payload ->> 'localId', '')::uuid;
  v_device_id uuid := nullif(payload ->> 'deviceId', '')::uuid;
  v_occurred_at timestamptz := coalesce(nullif(payload ->> 'createdAt', '')::timestamptz, now());
  v_sale jsonb := coalesce(payload -> 'payload', '{}'::jsonb);
  v_items jsonb := coalesce(payload -> 'payload' -> 'items', '[]'::jsonb);
  v_payment_text text := v_sale ->> 'paymentMethod';
  v_payment public.payment_method;
  v_customer_id uuid := nullif(v_sale ->> 'customerId', '')::uuid;
  v_shift_id uuid := nullif(v_sale ->> 'shiftId', '')::uuid;
  v_client_total numeric := nullif(v_sale ->> 'totalAmount', '')::numeric;
  v_register_id uuid;
  v_branch_id uuid;
  v_shift_owner uuid;
  v_shift_status text;
  v_shift_closed_at timestamptz;
  v_total numeric(14, 2);
  v_sale_id uuid;
  v_item jsonb;
  v_item_id uuid;
  v_presentation_id uuid;
    v_item_price numeric;
    v_catalog_price numeric;
  v_product_id uuid;
  v_sold_by_weight boolean;
  v_qty numeric;
  v_remaining numeric;
  v_deduct numeric;
  v_lot record;
  v_lots_used integer;
  v_single_lot uuid;
  v_fallback_lot uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if public.current_app_role() is null then
    raise exception 'La cuenta no está activa: no puede registrar ventas.' using errcode = '42501';
  end if;
  if payload ->> 'kind' is distinct from 'sale' then
    raise exception 'process_offline_sale solo acepta operaciones de tipo sale.' using errcode = '22023';
  end if;
  if v_local_id is null or v_device_id is null then
    raise exception 'La operación necesita localId y deviceId.' using errcode = '22023';
  end if;

  -- Idempotencia primero: un reintento de algo ya procesado no se vuelve a validar,
  -- porque el estado pudo cambiar (por ejemplo, el turno ya se cerró).
  if exists (select 1 from public.offline_operations where device_id = v_device_id and local_id = v_local_id) then
    return true;
  end if;

  if v_payment_text is null or not (v_payment_text = any (enum_range(null::public.payment_method)::text[])) then
    raise exception 'Medio de pago inválido: %. Valores válidos: cash, transfer, qr, credit.', coalesce(v_payment_text, '(vacío)')
      using errcode = '22023';
  end if;
  v_payment := v_payment_text::public.payment_method;

  if v_payment = 'credit' and v_customer_id is null then
    raise exception 'Una venta fiada necesita un cliente (RF-46).' using errcode = '22023';
  end if;

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'La venta no tiene productos.' using errcode = '22023';
  end if;

  if v_shift_id is not null then
    select cs.user_id, cs.register_id, r.branch_id, cs.status, cs.closed_at
      into v_shift_owner, v_register_id, v_branch_id, v_shift_status, v_shift_closed_at
    from public.cash_shifts cs
    join public.registers r on r.id = cs.register_id
    where cs.id = v_shift_id;

    if not found then
      raise exception 'El turno % todavía no existe en la nube; se reintentará.', v_shift_id using errcode = 'P0002';
    end if;
    -- Recuperación (RF-44): administración puede enviar la venta de un turno ajeno desde un
    -- respaldo del equipo que se perdió. La venta queda a nombre de quien la cobró.
    if v_shift_owner <> auth.uid() and not public.is_administrator() then
      raise exception 'El turno pertenece a otro usuario.' using errcode = '42501';
    end if;
  end if;

  -- RF-65/66: la venta descuenta de la sucursal de su caja; sin turno, de la del usuario.
  v_branch_id := coalesce(v_branch_id, public.current_branch_id());
  if v_branch_id is null then
    raise exception 'No hay una sucursal activa para registrar la venta.' using errcode = 'P0002';
  end if;

  -- El total lo calcula el servidor a partir de los ítems.
  select coalesce(sum(round((i ->> 'quantity')::numeric * (i ->> 'unitPrice')::numeric, 2)), 0)
    into v_total
  from jsonb_array_elements(v_items) i;

  insert into public.offline_operations(local_id, device_id, kind, payload, occurred_at, received_by)
  values (v_local_id, v_device_id, 'sale', v_sale, v_occurred_at, auth.uid())
  on conflict (device_id, local_id) do nothing;
  if not found then
    return true;
  end if;

  insert into public.sales(
    local_id, shift_id, register_id, branch_id, user_id, customer_id,
    payment_method, occurred_at, created_at, total_amount, status
  )
  values (
    v_local_id, v_shift_id, v_register_id, v_branch_id, coalesce(v_shift_owner, auth.uid()), v_customer_id,
    v_payment, v_occurred_at, v_occurred_at, v_total, 'closed'
  )
  returning id into v_sale_id;

  -- La venta llegó para un turno que ya se cerró (por ejemplo, administración lo cerró mientras el
  -- equipo estaba sin conexión). No se rechaza: la plata ya entró y la venta no se pierde. Queda
  -- para revisión, porque no está en el efectivo esperado que se guardó al cerrar.
  if v_shift_status = 'closed' then
    insert into public.stock_warnings (sale_id, message)
    values (v_sale_id, format('La venta llegó con el turno ya cerrado (cerrado el %s): no está en el efectivo esperado de ese cierre.',
      to_char(v_shift_closed_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI')));
  end if;

  if v_client_total is not null and abs(v_client_total - v_total) >= 0.01 then
    insert into public.stock_warnings (sale_id, message)
    values (v_sale_id, format('La caja informó un total de %s y el calculado es %s.', v_client_total, v_total));
  end if;

  for v_item in select value from jsonb_array_elements(v_items)
  loop
    v_presentation_id := (v_item ->> 'presentationId')::uuid;
    v_qty := (v_item ->> 'quantity')::numeric;
    v_item_price := (v_item ->> 'unitPrice')::numeric;


    if v_item_price is null then
      raise exception 'El precio unitario no puede ser negativo.' using errcode = '22023';
    end if;
    if v_qty is null then
      raise exception 'La cantidad no puede ser menor o igual a cero.' using errcode = '22023';
    end if;

    if v_item_price < 0 then
      raise exception 'El precio unitario no puede ser negativo.' using errcode = '22023';
    end if;
    if v_qty <= 0 then
      raise exception 'La cantidad no puede ser menor o igual a cero.' using errcode = '22023';
    end if;

    -- RF-69: el precio de referencia es el de la sucursal de la venta (propio o, si no tiene, el base).
    v_catalog_price := public.effective_sale_price(v_presentation_id, v_branch_id);
    if v_catalog_price is not null and v_item_price < (v_catalog_price * 0.5) then
      raise exception 'Precio offline sospechoso. Venta rechazada.' using errcode = '22023';
    end if;

    if v_catalog_price is not null and abs(v_catalog_price - v_item_price) >= 0.01 then
      insert into public.stock_warnings (sale_id, message)
      values (v_sale_id, format('Diferencia de precio en presentación %s: Cobrado $%s, Catálogo actual $%s.', v_presentation_id, v_item_price, v_catalog_price));
    end if;


    select product_id, sold_by_weight into v_product_id, v_sold_by_weight from public.product_presentations where id = v_presentation_id;
    if not found then
      raise exception 'Presentación inexistente: %', v_presentation_id using errcode = '23503';
    end if;

    insert into public.sale_items(local_id, sale_id, presentation_id, quantity, unit_price, subtotal)
    values (
      coalesce(nullif(v_item ->> 'localId', '')::uuid, gen_random_uuid()),
      v_sale_id,
      v_presentation_id,
      v_qty,
      (v_item ->> 'unitPrice')::numeric,
      round(v_qty * (v_item ->> 'unitPrice')::numeric, 2)
    )
    returning id into v_item_id;

    -- FEFO (RF-09) por vencimiento efectivo (RF-08). La bolsa abierta va primero (RF-12).
    v_remaining := v_qty;
    v_lots_used := 0;
    v_single_lot := null;
    for v_lot in
      select sl.id, sl.current_quantity
      from public.stock_lots sl
      join public.product_presentations pr on pr.id = sl.presentation_id
      join public.products p on p.id = pr.product_id
      where sl.presentation_id = v_presentation_id
        and sl.branch_id = v_branch_id
        and sl.current_quantity > 0
      order by
        (sl.status = 'open') desc,
        -- RF-12: la bolsa que ya se abrió va antes que las cerradas (todo lote nace 'open').
        (sl.opened_at is not null) desc,
        public.effective_expiry_date(sl.manufacturer_expiry_date, sl.opened_at, p.open_shelf_life_days) asc,
        sl.received_at asc,
        sl.id
      for update of sl
    loop
      exit when v_remaining <= 0;
      v_deduct := least(v_lot.current_quantity, v_remaining);

      update public.stock_lots set current_quantity = current_quantity - v_deduct where id = v_lot.id;
      insert into public.stock_movements(local_id, kind, product_id, lot_id, quantity, reason, user_id, occurred_at)
      values (gen_random_uuid(), 'sale', v_product_id, v_lot.id, -v_deduct, 'Venta ' || v_local_id, auth.uid(), v_occurred_at);

      v_remaining := v_remaining - v_deduct;
      v_lots_used := v_lots_used + 1;
      v_single_lot := v_lot.id;
    end loop;

    -- RF-38: el faltante agregado puede llegar hasta -10 unidades por presentación y sucursal; el
    -- granel (Balanza) no admite faltante. El trigger stock_lots_negative_floor rechaza el movimiento
    -- que excedería el límite que corresponda.
    if v_remaining > 0 then
      select sl.id into v_fallback_lot
      from public.stock_lots sl
      where sl.presentation_id = v_presentation_id
        and sl.branch_id = v_branch_id
      order by (sl.status = 'open') desc, sl.received_at desc, sl.id
      limit 1
      for update;

      if v_fallback_lot is not null then
        update public.stock_lots set current_quantity = current_quantity - v_remaining where id = v_fallback_lot;
        insert into public.stock_movements(local_id, kind, product_id, lot_id, quantity, reason, user_id, occurred_at)
        values (gen_random_uuid(), 'sale', v_product_id, v_fallback_lot, -v_remaining, 'Venta ' || v_local_id || ' (stock negativo)', auth.uid(), v_occurred_at);
        insert into public.stock_warnings (lot_id, sale_id, message)
        values (v_fallback_lot, v_sale_id, format('Stock negativo: faltaron %s unidades de la presentación.', v_remaining));
        v_lots_used := v_lots_used + 1;
        v_single_lot := case when v_lots_used = 1 then v_fallback_lot else v_single_lot end;
      elsif v_sold_by_weight then
        raise exception 'No hay stock a granel cargado en esta sucursal para esta presentación: la venta a granel no admite faltante.'
          using errcode = '22023';
      else
        insert into public.missing_items (product_id, reported_by, note, branch_id)
        values (v_product_id, auth.uid(), format('Venta sin lotes cargados en la sucursal. Faltante: %s.', v_remaining), v_branch_id);
        insert into public.stock_warnings (sale_id, message)
        values (v_sale_id, format('Venta sin lotes cargados en la sucursal para la presentación %s.', v_presentation_id));
      end if;
    end if;

    if v_lots_used = 1 then
      update public.sale_items set lot_id = v_single_lot where id = v_item_id;
    end if;
  end loop;

  -- RF-46: la venta fiada es un cargo en la cuenta del cliente.
  if v_payment = 'credit' and v_total > 0 then
    insert into public.credit_movements(local_id, customer_id, sale_id, kind, amount, note, user_id, occurred_at)
    values (v_local_id, v_customer_id, v_sale_id, 'charge', v_total, 'Venta fiada', auth.uid(), v_occurred_at);
  end if;

  return true;
end;
$function$
;

create or replace function public.set_presentation_scale(
  p_presentation_id uuid,
  p_sold_by_weight boolean,
  p_price_per_kg numeric default null,
  p_convert boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pr record;
  v_new_price numeric(14, 2);
begin
  if not public.is_administrator() then
    raise exception 'Solo la administradora configura la balanza.' using errcode = '42501';
  end if;

  select pr.id, pr.base_quantity, pr.sale_price, p.base_unit,
         exists (select 1 from public.stock_lots sl where sl.presentation_id = pr.id)
           or exists (select 1 from public.sale_items si where si.presentation_id = pr.id) as has_data
    into v_pr
  from public.product_presentations pr
  join public.products p on p.id = pr.product_id
  where pr.id = p_presentation_id
  for update of pr;

  if not found then
    raise exception 'Presentación inexistente.' using errcode = 'P0002';
  end if;

  if not p_sold_by_weight then
    update public.product_presentations set sold_by_weight = false where id = p_presentation_id;
    return;
  end if;

  if v_pr.base_unit not in ('gram', 'millilitre') then
    raise exception 'Solo los productos en gramos o mililitros se venden con balanza.' using errcode = '23514';
  end if;
  if v_pr.base_quantity <> 1 and v_pr.has_data then
    raise exception 'Esta presentación ya tiene stock o ventas en otra unidad. Creá una presentación nueva "granel" y marcala con Balanza.'
      using errcode = '22023';
  end if;
  if v_pr.base_quantity <> 1 and not p_convert then
    raise exception 'Esta presentación es de % fijos (por ejemplo, una bolsita). Convertirla en venta por peso cambia lo que es: confirmá la conversión.', v_pr.base_quantity
      using errcode = '22023';
  end if;
  if p_price_per_kg is null or p_price_per_kg <= 0 then
    raise exception 'Indicá el precio por kilo.' using errcode = '22023';
  end if;
  -- Precio por gramo con 2 decimales: es exacto si el precio por kilo es múltiplo de 10.
  if (p_price_per_kg * 100) % 1000 <> 0 then
    raise exception 'El precio por kilo tiene que ser múltiplo de $10 (por ejemplo, $3.150 y no $3.155).' using errcode = '22023';
  end if;

  v_new_price := p_price_per_kg / 1000;

  -- Los precios por sucursal estaban por presentación (por ejemplo, la bolsa de 500 g): pasan a
  -- precio por gramo, redondeado a $10 el kilo como el precio base.
  if v_pr.base_quantity <> 1 then
    update public.branch_prices
    set sale_price = round(sale_price / v_pr.base_quantity * 100) / 100, updated_at = now()
    where presentation_id = p_presentation_id;
  end if;

  -- trg_log_price_history registra una sola entrada si cambia sale_price.
  update public.product_presentations
  set sold_by_weight = true, base_quantity = 1, sale_price = v_new_price
  where id = p_presentation_id;
end;
$$;

create or replace function public.guard_product_base_unit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.base_unit is distinct from old.base_unit and exists (
    select 1 from public.product_presentations pr
    where pr.product_id = new.id and (
      pr.sold_by_weight
      or exists (select 1 from public.stock_lots sl where sl.presentation_id = pr.id)
      or exists (select 1 from public.sale_items si where si.presentation_id = pr.id)
    )
  ) then
    raise exception 'No se puede cambiar la unidad de % : ya tiene balanza, stock o ventas en la unidad actual. Creá un producto nuevo.', new.name
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_product_base_unit() from public, anon, authenticated;

drop trigger if exists products_guard_base_unit on public.products;
create trigger products_guard_base_unit
  before update of base_unit on public.products
  for each row execute function public.guard_product_base_unit();

revoke execute on function public.bulk_update_prices(numeric, text, uuid, boolean, numeric, uuid) from anon, public;
grant execute on function public.bulk_update_prices(numeric, text, uuid, boolean, numeric, uuid) to authenticated;
revoke execute on function public.merge_classifier(text, uuid, uuid) from anon, public;
grant execute on function public.merge_classifier(text, uuid, uuid) to authenticated;
revoke execute on function public.set_presentation_scale(uuid, boolean, numeric, boolean) from anon, public;
grant execute on function public.set_presentation_scale(uuid, boolean, numeric, boolean) to authenticated;
revoke execute on function public.process_offline_sale(jsonb) from anon, public;
grant execute on function public.process_offline_sale(jsonb) to authenticated;
