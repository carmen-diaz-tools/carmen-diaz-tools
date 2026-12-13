-- Lista compartida de tipos y marcas para el SKU.
-- Pegar entero en Supabase -> SQL Editor -> Run. Se puede ejecutar más de una vez.

create table if not exists public.diccionario (
  lista      text not null check (lista in ('tipos', 'marcas')),
  codigo     text not null check (codigo ~ '^[A-Z0-9]{3}$'),
  nombre     text not null check (length(btrim(nombre)) between 1 and 60),
  creado_en  timestamptz not null default now(),
  creado_por uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (lista, codigo)
);

-- Seguridad: sin sesión no se ve ni se toca nada. Con la cuenta de la tienda
-- se puede leer, añadir y eliminar (manteniendo pulsado en el desplegable),
-- pero no cambiar un código o un nombre: así nadie pisa un código que ya está
-- en uso en Shopify. Para corregir algo, eliminarlo y volver a añadirlo.
alter table public.diccionario enable row level security;

drop policy if exists "leer con sesion" on public.diccionario;
create policy "leer con sesion" on public.diccionario
  for select to authenticated using (true);

drop policy if exists "anadir con sesion" on public.diccionario;
create policy "anadir con sesion" on public.diccionario
  for insert to authenticated with check (creado_por = auth.uid());

drop policy if exists "eliminar con sesion" on public.diccionario;
create policy "eliminar con sesion" on public.diccionario
  for delete to authenticated using (true);

revoke all on public.diccionario from anon, authenticated;
grant select, insert, delete on public.diccionario to authenticated;

-- Lista inicial (la de data/tipos.json y data/marcas.json). Si ya están, no
-- hace nada; lo que se haya eliminado desde la app no vuelve a aparecer salvo
-- que se ejecute este archivo otra vez.
insert into public.diccionario (lista, codigo, nombre)
select l.lista, j.key, j.value
from (values
  ('tipos', '{"SUJ":"Sujetador","BRA":"Braga","SLI":"Slip","BOX":"Bóxer","FAJ":"Faja","CAM":"Camiseta","PIJ":"Pijama","BAN":"Bañador","BIK":"Bikini","TAN":"Tankini"}'::jsonb),
  ('marcas', '{"SEL":"Selene","ABA":"Abanderado","AVE":"Avet","DAR":"Dark Elephant","HEA":"Heat Underwear","MIA":"Mia Mia","NAI":"Naiara","PRO":"Promise","RAP":"Rapife","YSA":"Ysabel Mora"}'::jsonb)
) as l (lista, datos)
cross join lateral jsonb_each_text(l.datos) as j
on conflict (lista, codigo) do nothing;
