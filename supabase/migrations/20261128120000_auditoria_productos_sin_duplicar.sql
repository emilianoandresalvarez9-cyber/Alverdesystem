-- B-01 (auditoría del 20/10/2026): el historial de productos quedaba duplicado.
--
-- `products` tenía dos triggers de historial:
--   products_audit      (fase 0) AFTER INSERT OR UPDATE → entidad 'product'; al crear un producto
--                       dejaba una fila por columna, incluidas id, created_at y updated_at.
--   trg_audit_products  (fase 1) AFTER UPDATE → entidad 'products', el mismo formato que usan las
--                       demás tablas y el único que `audit_history_search` sabe nombrar.
-- Cada cambio quedaba dos veces; las filas 'product' salían sin nombre, no se encontraban por
-- texto y llenaban el límite de 200 del historial (RF-60).
--
-- Queda sólo trg_audit_products. Crear un producto deja de escribir historial, igual que crear
-- una marca, un rubro o un cliente: el historial registra cambios (el alta tiene created_at).
--
-- Filas viejas con entidad 'product':
--   1. las que tienen su gemela 'products' (mismo producto, campo e instante) se borran: son la
--      copia exacta;
--   2. las de id / created_at / updated_at y las que van de vacío a vacío (columnas sin cargar en
--      el alta) se borran: no son cambios;
--   3. el resto (valores del alta y cambios anteriores a la fase 1) pasa a 'products', así el
--      historial las muestra con el nombre del producto.
-- Se puede correr más de una vez.

drop trigger if exists products_audit on public.products;
drop function if exists public.audit_product_changes();

delete from public.audit_history h
where h.entity = 'product'
  and exists (
    select 1
    from public.audit_history t
    where t.entity = 'products'
      and t.entity_id = h.entity_id
      and t.field = h.field
      and t.occurred_at = h.occurred_at
  );

delete from public.audit_history
where entity = 'product'
  and (
    field in ('id', 'created_at', 'updated_at')
    or (coalesce(old_value, 'null'::jsonb) = 'null'::jsonb and coalesce(new_value, 'null'::jsonb) = 'null'::jsonb)
  );

update public.audit_history set entity = 'products' where entity = 'product';
