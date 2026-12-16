-- Pedidos de clientes (encargos): lo que un cliente pide y hoy no hay, para avisarle cuando llegue.
--
-- Hasta ahora no había dónde anotarlos y se usaba la lista de Faltantes como parche. Una
-- tabla propia, con el nombre del cliente, lo que pide y en qué quedó:
--
--   customer_orders   nombre del cliente, teléfono (opcional), qué pide, nota (opcional),
--                     estado (pendiente → avisado → entregado, o cancelado) y quién lo cargó.
--
-- Sólo administración la lee y la cambia (pedido del dueño: el empleado no la ve).
-- El cliente y lo pedido van como texto: un encargo puede ser de alguien que no está en
-- Clientes y de algo que todavía no está cargado como producto.

create table if not exists public.customer_orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  phone text check (phone is null or char_length(phone) <= 40),
  requested text not null check (char_length(btrim(requested)) between 1 and 300),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pendiente'
    check (status in ('pendiente', 'avisado', 'entregado', 'cancelado')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.customer_orders is
  'Pedidos de clientes (encargos): quién pide, qué pide y en qué estado está. Sólo administración.';

create index if not exists customer_orders_status_created_idx
  on public.customer_orders (status, created_at desc);

alter table public.customer_orders enable row level security;

drop policy if exists "administración maneja los pedidos de clientes" on public.customer_orders;
create policy "administración maneja los pedidos de clientes" on public.customer_orders
  for all to authenticated
  using ((select public.is_administrator()))
  with check ((select public.is_administrator()));

revoke all on public.customer_orders from anon, public;
grant select, insert, update, delete on public.customer_orders to authenticated;

create or replace function public.touch_customer_order()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists customer_orders_touch on public.customer_orders;
create trigger customer_orders_touch before update on public.customer_orders
  for each row execute function public.touch_customer_order();
