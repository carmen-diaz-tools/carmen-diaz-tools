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
-- se puede leer y añadir, pero no cambiar ni borrar (así nadie pisa un código
-- que ya está en uso en Shopify). Para corregir algo, hacerlo desde el panel.
alter table public.diccionario enable row level security;

drop policy if exists "leer con sesion" on public.diccionario;
create policy "leer con sesion" on public.diccionario
  for select to authenticated using (true);

drop policy if exists "anadir con sesion" on public.diccionario;
create policy "anadir con sesion" on public.diccionario
  for insert to authenticated with check (creado_por = auth.uid());

revoke all on public.diccionario from anon, authenticated;
grant select, insert on public.diccionario to authenticated;
