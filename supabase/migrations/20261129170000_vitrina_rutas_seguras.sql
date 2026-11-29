-- Vitrinas del sitio: la ruta de la foto no puede tener tramos «..» ni barras dobles.
--
-- La regla de 20261129160000 sólo exigía letras, números y / _ . -, y dejaba pasar algo como
-- «a/../../otra-cosa». Sólo administración escribe esas rutas y el sitio ya las descarta, pero
-- la base tiene que rechazarlas por su cuenta. Las rutas que arma el sistema
-- (<producto>/<número>.webp) cumplen.

alter table public.showcase_items drop constraint if exists showcase_items_photo_path_segura;
alter table public.showcase_items add constraint showcase_items_photo_path_segura
  check (photo_path is null or (photo_path !~ '(^|/)\.\.?(/|$)' and photo_path !~ '//' and photo_path !~ '/$'));
