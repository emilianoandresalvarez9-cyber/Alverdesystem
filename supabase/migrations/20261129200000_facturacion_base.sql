-- Facturación electrónica ARCA, etapa 1: la base, sin conexión con ARCA todavía.
--
--   fiscal_settings   por sucursal: si factura, CUIT, condición fiscal, punto de venta y entorno
--                     (homologación o producción). Sólo administración la lee y la cambia; cada
--                     cambio queda en el historial.
--   invoices          una factura por venta. La crea la base al entrar la venta si la sucursal
--                     factura, en estado «pending». La etapa 2 (función de servidor con el
--                     certificado) las toma y les pone CAE y número. Desde el navegador nadie
--                     escribe: el personal activo las lee (su sucursal; administración, todas).
--   retry_invoice()   administración vuelve a poner en cola una factura rechazada.
--
-- Anular una venta con la factura todavía pendiente la cancela. Si ya tiene CAE, queda como está:
-- la nota de crédito es la etapa 3.
--
-- Plan completo: docs/decisiones/facturacion-arca.md.

create table if not exists public.fiscal_settings (
  -- id propio: el historial (log_audit_change) registra cada cambio por id.
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null unique references public.branches(id) on delete cascade,
  enabled boolean not null default false,
  cuit text check (cuit is null or cuit ~ '^\d{11}$'),
  tax_condition text not null default 'monotributo' check (tax_condition in ('monotributo', 'responsable_inscripto')),
  point_of_sale integer check (point_of_sale is null or point_of_sale between 1 and 99998),
  environment text not null default 'homologacion' check (environment in ('homologacion', 'produccion')),
  updated_at timestamptz not null default now(),
  constraint fiscal_settings_completa_para_facturar check (not enabled or (cuit is not null and point_of_sale is not null))
);

comment on table public.fiscal_settings is
  'Facturación ARCA por sucursal: CUIT, condición fiscal, punto de venta y entorno. Sólo administración.';

alter table public.fiscal_settings enable row level security;
drop policy if exists "administración maneja la facturación" on public.fiscal_settings;
create policy "administración maneja la facturación" on public.fiscal_settings
  for all to authenticated
  using ((select public.is_administrator()))
  with check ((select public.is_administrator()));

revoke all on public.fiscal_settings from anon, public;
grant select, insert, update on public.fiscal_settings to authenticated;

create or replace function public.touch_fiscal_settings()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists fiscal_settings_touch on public.fiscal_settings;
create trigger fiscal_settings_touch before update on public.fiscal_settings
  for each row execute function public.touch_fiscal_settings();

drop trigger if exists audit_fiscal_settings on public.fiscal_settings;
create trigger audit_fiscal_settings after insert or update on public.fiscal_settings
  for each row execute function public.log_audit_change();

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null unique references public.sales(id),
  branch_id uuid not null references public.branches(id),
  status text not null default 'pending' check (status in ('pending', 'authorized', 'rejected', 'cancelled')),
  environment text not null check (environment in ('homologacion', 'produccion')),
  -- Códigos de comprobante de ARCA: 6 Factura B, 11 Factura C.
  voucher_type smallint not null check (voucher_type in (6, 11)),
  point_of_sale integer not null,
  voucher_number bigint,
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  cae text check (cae is null or cae ~ '^\d{14}$'),
  cae_due_date date,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  authorized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoices_autorizada_con_cae check (status <> 'authorized' or (cae is not null and voucher_number is not null and cae_due_date is not null))
);

create unique index if not exists invoices_numero_unico
  on public.invoices (environment, point_of_sale, voucher_type, voucher_number)
  where voucher_number is not null;
create index if not exists invoices_branch_status_idx on public.invoices (branch_id, status, created_at desc);

comment on table public.invoices is
  'Una factura ARCA por venta. La crea la base; CAE y número los pone la función de servidor. Sin escritura desde el navegador.';

alter table public.invoices enable row level security;
drop policy if exists "personal activo lee facturas de su sucursal" on public.invoices;
create policy "personal activo lee facturas de su sucursal" on public.invoices
  for select to authenticated
  using ((select public.is_active_staff()) and ((select public.is_administrator()) or branch_id = (select public.current_branch_id())));

revoke all on public.invoices from anon, public, authenticated;
grant select on public.invoices to authenticated;

create or replace function public.touch_invoice()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists invoices_touch on public.invoices;
create trigger invoices_touch before update on public.invoices
  for each row execute function public.touch_invoice();

-- La venta que entra en una sucursal que factura deja su factura pendiente. Va en un trigger para
-- no tocar process_offline_sale: la venta y su factura entran en la misma transacción.
create or replace function public.invoice_for_new_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.fiscal_settings;
begin
  if new.status <> 'closed' then
    return new;
  end if;
  select * into v_settings from public.fiscal_settings where branch_id = new.branch_id and enabled;
  if not found then
    return new;
  end if;
  insert into public.invoices (sale_id, branch_id, environment, voucher_type, point_of_sale, total_amount)
  values (
    new.id, new.branch_id, v_settings.environment,
    case v_settings.tax_condition when 'monotributo' then 11 else 6 end,
    v_settings.point_of_sale, new.total_amount
  )
  on conflict (sale_id) do nothing;
  return new;
end;
$$;

revoke all on function public.invoice_for_new_sale() from public, anon, authenticated;

drop trigger if exists sales_invoice_after_insert on public.sales;
create trigger sales_invoice_after_insert after insert on public.sales
  for each row execute function public.invoice_for_new_sale();

-- Anular una venta cuya factura no se emitió todavía: ya no hay que emitirla.
create or replace function public.invoice_cancel_on_void()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'closed' and new.status = 'voided' then
    update public.invoices
    set status = 'cancelled', last_error = null
    where sale_id = new.id and status in ('pending', 'rejected');
  end if;
  return new;
end;
$$;

revoke all on function public.invoice_cancel_on_void() from public, anon, authenticated;

drop trigger if exists sales_invoice_cancel_on_void on public.sales;
create trigger sales_invoice_cancel_on_void after update of status on public.sales
  for each row execute function public.invoice_cancel_on_void();

create or replace function public.retry_invoice(p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_administrator() then
    raise exception 'Sólo administración vuelve a enviar una factura.' using errcode = '42501';
  end if;
  update public.invoices
  set status = 'pending', attempts = 0, last_error = null
  where id = p_invoice_id and status = 'rejected';
  if not found then
    raise exception 'Sólo se vuelve a enviar una factura rechazada.' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.retry_invoice(uuid) from public, anon;
grant execute on function public.retry_invoice(uuid) to authenticated;

comment on function public.retry_invoice(uuid) is
  'Facturación: administración vuelve a poner en cola una factura rechazada (por ejemplo, después de corregir el punto de venta).';
