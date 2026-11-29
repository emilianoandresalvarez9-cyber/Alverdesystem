-- Cierre de caja: el efectivo contado queda guardado junto al esperado (RF-32).
--
-- Hasta ahora el cierre sólo mostraba el efectivo esperado (inicial + ventas en efectivo) y nadie
-- anotaba cuánto había de verdad en la caja, así que un faltante no dejaba rastro. Ahora quien
-- cierra puede cargar lo que contó; la diferencia se calcula comparando las dos columnas.
--
-- Reglas (guard_cash_shift, mismo cuerpo que en 20261010050000 más estas dos):
-- - Desde la caja, el contado sólo se carga en el mismo cambio que cierra el turno. Después lo
--   corrige administración, y el cambio queda en el historial (log_audit_change).
-- - Al abrir un turno no se puede traer un contado.
alter table public.cash_shifts
  add column if not exists counted_cash numeric(14,2) check (counted_cash is null or counted_cash >= 0);

comment on column public.cash_shifts.counted_cash is
  'Efectivo que contó quien cerró el turno. La diferencia con final_balance es el sobrante o faltante. Null: no se contó.';

create or replace function public.guard_cash_shift()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_restricted boolean := public.is_api_role() and not public.is_administrator();
begin
  if tg_op = 'INSERT' then
    if v_restricted then
      if new.status is distinct from 'open' or new.closed_at is not null or new.final_balance is not null
         or new.counted_cash is not null then
        raise exception 'Un turno se abre abierto: el cierre lo registra el sistema.' using errcode = '42501';
      end if;
      if new.initial_balance is null or new.initial_balance < 0 then
        raise exception 'El monto inicial del turno no puede ser negativo.' using errcode = '22023';
      end if;
    end if;
    return new;
  end if;

  if v_restricted then
    if new.id is distinct from old.id
       or new.register_id is distinct from old.register_id
       or new.user_id is distinct from old.user_id
       or new.opened_at is distinct from old.opened_at
       or new.initial_balance is distinct from old.initial_balance
       or new.created_at is distinct from old.created_at then
      raise exception 'El monto inicial, la caja y la apertura de un turno no se cambian. Si hubo un error, lo corrige administración.'
        using errcode = '42501';
    end if;
    if new.status is not distinct from old.status
       and (new.final_balance is distinct from old.final_balance or new.closed_at is distinct from old.closed_at) then
      raise exception 'El efectivo esperado y la hora de cierre los registra el sistema al cerrar el turno.'
        using errcode = '42501';
    end if;
    if new.counted_cash is distinct from old.counted_cash
       and not (old.status = 'open' and new.status = 'closed') then
      raise exception 'El efectivo contado se carga al cerrar el turno. Si hubo un error, lo corrige administración.'
        using errcode = '42501';
    end if;
  end if;

  if old.status = 'open' and new.status = 'closed' then
    new.closed_at := now();
    new.final_balance := new.initial_balance + coalesce((
      select sum(s.total_amount)
      from public.sales s
      where s.shift_id = new.id and s.status = 'closed' and s.payment_method = 'cash'
    ), 0);
  end if;
  return new;
end;
$$;

-- Una corrección del contado en un turno ya cerrado queda en el historial, como las del esperado.
drop trigger if exists audit_cash_shift_corrections on public.cash_shifts;
create trigger audit_cash_shift_corrections
after update on public.cash_shifts
for each row
when (
  old.initial_balance is distinct from new.initial_balance
  or old.register_id is distinct from new.register_id
  or old.user_id is distinct from new.user_id
  or old.opened_at is distinct from new.opened_at
  or (old.status = 'closed' and (
    new.status is distinct from old.status
    or new.final_balance is distinct from old.final_balance
    or new.closed_at is distinct from old.closed_at
    or new.counted_cash is distinct from old.counted_cash
  ))
)
execute function public.log_audit_change();
