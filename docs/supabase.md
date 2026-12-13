# Lista compartida de tipos y marcas (Supabase)

Con esto, un tipo o una marca que se añada desde un móvil (por ejemplo **Body**) aparece en el desplegable de todos los móviles. Mientras no esté configurado, cada móvil guarda su propia lista.

Se hace una sola vez y lleva unos 10 minutos. Supabase es gratis para este uso.

## 1. Crear la cuenta y el proyecto

1. Entra en <https://supabase.com> y pulsa **Start your project**. Regístrate con el **email de la tienda**.
2. **New project**:
   - Name: `carmen-diaz-tools`
   - Database password: pulsa **Generate a password** y guárdala en un sitio seguro (no se usa en la app).
   - Region: **West EU (Ireland)** o **Central EU (Frankfurt)**.
3. Espera a que termine de crearse (1-2 minutos).

## 2. Crear la tabla

1. Menú de la izquierda → **SQL Editor** → **New query**.
2. Pega todo el contenido de [`supabase/diccionario.sql`](../supabase/diccionario.sql) y pulsa **Run**. Debe decir *Success*.

## 3. Cerrar el registro y crear la cuenta de la tienda

La app es pública, así que nadie más debe poder crearse una cuenta.

1. **Authentication** → **Sign In / Providers** (o *Providers* → *Email*): desactiva **Allow new users to sign up** y guarda.
2. **Authentication** → **Users** → **Add user** → **Create new user**:
   - Email: el de la tienda.
   - Password: una contraseña larga. Es la que se escribe una vez en cada móvil.
   - Marca **Auto Confirm User**.

## 4. Copiar los dos datos para la app

**Project Settings** → **API** (o *Data API* y *API Keys*):

- **Project URL**, algo como `https://abcdefgh.supabase.co`.
- La clave **anon public** (o **publishable**, empieza por `sb_publishable_`).

Pégalos en [`app/js/config.js`](../app/js/config.js), en `SUPABASE_URL` y `SUPABASE_ANON_KEY`.

**Nunca** pegues la clave **service_role** ni la **secret**: esas dan acceso total y el código es público.

## 5. Conectar cada móvil

Al abrir la app después del PIN aparece **Conectar este móvil**: email y contraseña de la tienda, una sola vez. Si se pulsa **Ahora no**, en el inicio queda un aviso con el botón **Conectar**.

Los tipos y marcas que ya se hubieran añadido en un móvil antes de conectarlo se suben solos a la lista compartida.

## Corregir o borrar un tipo o una marca

Desde la app se puede añadir y eliminar (manteniendo pulsado en el desplegable), pero no cambiar un código o un nombre, para que nadie pise un código que ya está en Shopify. Para corregir un nombre: eliminarlo y volver a añadirlo, o **Table Editor** → `diccionario`.

La lista completa (también los tipos y marcas de siempre) vive en esta tabla. `data/tipos.json` y `data/marcas.json` solo se usan en un móvil que nunca se ha conectado.

## Función "dashboard" (datos de Shopify)

La herramienta Dashboards pide los datos a la función `supabase/functions/dashboard/index.ts`, que es la única que tiene la clave de Shopify.

1. **Secretos** (Supabase → Edge Functions → Secrets):
   - `SHOPIFY_SHOP` = `6kh28w-4x.myshopify.com`
   - `SHOPIFY_CLIENT_ID` y `SHOPIFY_CLIENT_SECRET`: los de la app "Carmen Díaz Herramientas" del Dev Dashboard de Shopify.
2. **Publicar la función**: `npx supabase functions deploy dashboard --project-ref vrijvqnrupeydqehofzb --no-verify-jwt`, o crearla en el panel (Edge Functions → Deploy a new function → Via Editor) con el nombre `dashboard`, pegando `index.ts` y con "Verify JWT" desactivado. La propia función comprueba la sesión de la tienda.
3. La app de Shopify necesita los permisos `read_reports`, `read_orders`, `read_all_orders`, `read_products` y `read_inventory`.
