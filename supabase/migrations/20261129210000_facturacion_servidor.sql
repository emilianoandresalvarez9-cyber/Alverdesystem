-- Facturación electrónica ARCA, etapa 2: lo que usa la función de servidor arca-facturar.
--
--   arca_tickets           el ticket de acceso de WSAA (dura unas 12 h). Se reusa: pedir otro con
--                          uno vigente lo rechaza ARCA («coe.alreadyAuthenticated»).
--   arca_runner            una sola corrida a la vez (lease con vencimiento). Dos corridas juntas
--                          pedirían el mismo número de comprobante.
--   arca_* (funciones)     los cambios de estado de una factura, en un solo lugar y probados con
--                          pgTAP. Sólo service_role (la función de servidor) las ejecuta.
--
-- Una factura autorizada ya no cambia: lo impide un trigger, también para service_role.

create table if not exists public.arca_tickets (
  environment text not null check (environment in ('homologacion', 'produccion')),
  cuit text not null check (cuit ~ '^\d{11}$'),
  service text not null default 'wsfe',
  token text not null,
  sign text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (environment, cuit, service)
);
alter table public.arca_tickets enable row level security;
revoke all on public.arca_tickets from anon, authenticated, public;
grant select, insert, update, delete on public.arca_tickets to service_role;
comment on table public.arca_tickets is 'Ticket de acceso de ARCA (WSAA). Sólo la función de servidor; nadie desde el navegador.';

create table if not exists public.arca_runner (
  id smallint primary key default 1 check (id = 1),
  holder text,
  locked_until timestamptz not null default '-infinity'
);
insert into public.arca_runner (id) values (1) on conflict (id) do nothing;
alter table public.arca_runner enable row level security;
revoke all on public.arca_runner from anon, authenticated, public;
grant select, update on public.arca_runner to service_role;

create or replace function public.arca_take_lease(p_holder text, p_seconds integer default 120)
returns boolean
language sql
security definer
set search_path = public
as $$
  update public.arca_runner
  set holder = p_holder, locked_until = now() + make_interval(secs => greatest(p_seconds, 10))
  where id = 1 and (locked_until < now() or holder = p_holder)
  returning true;
$$;

create or replace function public.arca_release_lease(p_holder text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.arca_runner set holder = null, locked_until = '-infinity' where id = 1 and holder = p_holder;
$$;

-- Antes de pedir el CAE se guarda el número que se va a usar. Si la respuesta de ARCA se pierde,
-- la corrida siguiente consulta ese número (FECompConsultar) en vez de pedir otro.
create or replace function public.arca_reserve_number(p_invoice_id uuid, p_number bigint)
returns boolean
language sql
security definer
set search_path = public
as $$
  update public.invoices
  set voucher_number = p_number
  where id = p_invoice_id and status = 'pending' and voucher_number is null
  returning true;
$$;

create or replace function public.arca_mark_authorized(p_invoice_id uuid, p_number bigint, p_cae text, p_cae_due date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.invoices
  set status = 'authorized', voucher_number = p_number, cae = p_cae, cae_due_date = p_cae_due,
      authorized_at = now(), last_error = null
  where id = p_invoice_id and status = 'pending';
  if not found then
    raise exception 'La factura % no está pendiente.', p_invoice_id using errcode = '22023';
  end if;
end;
$$;

-- Rechazo definitivo de ARCA: el número no se usó y queda libre.
create or replace function public.arca_mark_rejected(p_invoice_id uuid, p_error text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.invoices
  set status = 'rejected', voucher_number = null, last_error = left(p_error, 500), attempts = attempts + 1
  where id = p_invoice_id and status = 'pending';
$$;

-- Falla pasajera (red, ARCA caído): se reintenta; a los 5 intentos queda rechazada para que
-- administración la mire. El número reservado se conserva: puede haber llegado a ARCA.
create or replace function public.arca_mark_retry(p_invoice_id uuid, p_error text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.invoices
  set attempts = attempts + 1,
      last_error = left(p_error, 500),
      status = case when attempts + 1 >= 5 then 'rejected' else status end
  where id = p_invoice_id and status = 'pending';
$$;

-- El número reservado no llegó a ARCA y otro comprobante ya lo tomó: se libera para pedir otro.
create or replace function public.arca_release_number(p_invoice_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.invoices set voucher_number = null where id = p_invoice_id and status = 'pending';
$$;

do $grants$
declare
  f text;
begin
  foreach f in array array[
    'arca_take_lease(text, integer)', 'arca_release_lease(text)', 'arca_reserve_number(uuid, bigint)',
    'arca_mark_authorized(uuid, bigint, text, date)', 'arca_mark_rejected(uuid, text)',
    'arca_mark_retry(uuid, text)', 'arca_release_number(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end
$grants$;

-- Una factura con CAE es un comprobante emitido: no se cambia ni se borra. Una corrección es una
-- nota de crédito (etapa 3).
create or replace function public.guard_authorized_invoice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'authorized' then
      raise exception 'Una factura emitida no se borra.' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status = 'authorized' then
    raise exception 'Una factura emitida no se cambia: la corrección es una nota de crédito.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_authorized_invoice() from public, anon, authenticated;

drop trigger if exists invoices_guard_authorized on public.invoices;
create trigger invoices_guard_authorized before update or delete on public.invoices
  for each row execute function public.guard_authorized_invoice();

grant select, update on public.invoices to service_role;
grant select on public.fiscal_settings, public.sales to service_role;
