-- Vitrinas del sitio: la base también limita a 8 productos por vitrina.
--
-- Hasta ahora el tope de 8 (SHOWCASE_LIMIT en src/modules/admin/showcaseRules.ts) lo ponía sólo la
-- pantalla de Administración. Con dos pestañas abiertas, o con un INSERT directo, una vitrina podía
-- quedar con más. El trigger cuenta los de la vitrina de destino antes de agregar o mover uno y
-- rechaza el noveno con un mensaje en castellano.
--
-- El bloqueo por vitrina (pg_advisory_xact_lock) evita que dos altas simultáneas cuenten 7 las dos
-- y dejen 9.

create or replace function public.showcase_items_tope()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  tope constant integer := 8;
  ocupados integer;
begin
  if tg_op = 'UPDATE' and new.section = old.section then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('showcase:' || new.section));

  select count(*) into ocupados
  from public.showcase_items
  where section = new.section and id <> new.id;

  if ocupados >= tope then
    raise exception 'La vitrina % ya tiene % productos: sacá uno antes de agregar otro.', new.section, tope
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.showcase_items_tope() from public, anon;

drop trigger if exists showcase_items_tope on public.showcase_items;
create trigger showcase_items_tope before insert or update of section on public.showcase_items
  for each row execute function public.showcase_items_tope();

comment on function public.showcase_items_tope() is
  'Vitrinas del sitio: como máximo 8 productos por vitrina (el mismo tope que la pantalla).';
