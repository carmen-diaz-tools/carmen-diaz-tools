# Decisiones

## App web en GitHub Pages, sin build ni dependencias
Se instala desde el navegador ("Añadir a inicio") en Android e iOS. No hay que publicar en ninguna tienda de apps ni mantener un servidor. Al no tener dependencias, no se rompe con el tiempo. Un service worker la deja funcionar sin conexión.

## Sin base de datos en la primera versión
El catálogo vive en Shopify. Lo único que se guarda (último tipo y marca usados, tipos y marcas añadidos desde la app) va en `localStorage`, a través de `app/js/storage.js`. Si más adelante hace falta compartir datos entre dispositivos (historial de etiquetas, control de duplicados), se conectará Supabase en ese archivo, con login real y RLS para que los datos no sean públicos.

## Lista compartida de tipos y marcas (Supabase)
Los tipos y marcas añadidos desde la app se comparten entre móviles en una tabla de Supabase (`supabase/diccionario.sql`). Se usa la API REST directamente con `fetch` (`app/js/supabase.js`), sin librerías, para seguir sin dependencias. Una sola cuenta de la tienda, escrita una vez en cada móvil; el registro público está cerrado y las reglas RLS solo dejan leer, añadir y eliminar con sesión, nunca cambiar, para que no se pise un código que ya está en Shopify. La lista completa vive en Supabase (los JSON del repo quedan como respaldo para un móvil que nunca se ha conectado), así se puede eliminar cualquier tipo o marca. Para eliminar, el desplegable nativo se sustituye por uno propio (`tools/sku/selector.js`), porque el del sistema no avisa de la pulsación larga. Lo añadido sin conexión se guarda en el móvil y se sube después. El PIN sigue como cierre rápido del día a día.

## PIN
El código está en un repositorio público, así que el PIN (guardado como hash) solo evita que alguien entre por casualidad. No protege datos, y ahora mismo no hay ninguno que proteger.

## Código de barras
- Si el producto trae **EAN** del fabricante, se imprime ese EAN, que es lo que ya tiene Shopify en "Código de barras".
- Si no lo trae, se imprime el **SKU**, que hay que poner también en "Código de barras" en Shopify, porque el POS busca por ese campo.
- Se usa Code 128 en los dos casos. Los tramos numéricos van en el juego C, así que un EAN ocupa poco y sus barras salen gruesas.

## Tamaño de la imagen: 696 × 271 px
Es el área de impresión de la DK-11209 (62 × 29 mm) a 300 ppp, según la tabla de etiquetas de `brother_ql`. El rollo continuo de 62 mm tiene el mismo ancho, así que la oferta usa el mismo tamaño. Las barras usan anchos de píxel enteros: si la imagen se imprime al 100 %, salen nítidas.

## Formato del SKU
`TIPO(3)-MARCA(3)-MODELO(6)-TALLA(3)-COLOR(6)`. Las longitudes son distintas a las del formato antiguo, así que un SKU nuevo no puede chocar con uno existente.

## Logo e iconos
Salen de `branding/` con `scripts/build-assets.ps1`. En la etiqueta va el logo láser **simplificado** (solo texto y corazón), que la guía de marca recomienda para etiquetas pequeñas; el dibujo de la lencería no se distingue a 62 × 29 mm. El precio es lo más grande de la etiqueta y se reduce solo si no cabe junto al logo.

## Generador de SKU separado
Es la misma lógica que el paso 1 del generador de etiquetas (`tools/sku/`), pero como herramienta propia, para dar de alta productos en Shopify sin imprimir nada. Desde ahí se puede pasar al generador de etiquetas con el SKU ya puesto.

## Dashboards (Shopify a través de Supabase)
La app no habla con Shopify directamente: la clave de la app de Shopify ("Carmen Díaz Herramientas", solo lectura) no puede ir en un repositorio público. La guarda una función de Supabase (`supabase/functions/dashboard`), en sus secretos, y solo contesta a quien tiene sesión con la cuenta de la tienda. La función no acepta consultas libres: la app elige periodo y canal de una lista cerrada y las consultas ShopifyQL se montan en la función. Las gráficas son SVG hechos a mano (`tools/dashboards/charts.js`), sin librerías. Cada canal tiene siempre el mismo color (tienda física azul, online naranja), cada gráfica tiene tooltip y una tabla con los datos ("Ver datos"), y nunca hay dos ejes. Las sesiones son solo de la web y no dependen del canal elegido. No hay panel de clientes nuevos o recurrentes porque las ventas de la tienda física no llevan cliente.

## Rendimiento de productos e Inventario
- **Días en venderse** = stock medio del periodo ((inicial + final) / 2) entre unidades vendidas por día. Es la rotación de inventario estándar; seguir cada unidad desde que entra hasta que sale sería más exacto pero mucho más pesado, y Shopify no lo da hecho. Solo cuenta productos activos.
- **Se está acabando**: variante con ventas en los últimos 60 días y menos de 14 días de stock a ese ritmo, o con 1 unidad o menos. Un número fijo de unidades no sirve solo: 3 unidades de algo que vende 1 al mes es tranquilo y de algo que vende 1 al día es urgente. Los dos límites se cambian en la herramienta.
- **Pedido sugerido** = lo que se vende en N semanas menos el stock, mínimo 1.
- **Tallas**: se leen del título de la variante ("Negro / 100C") y, si no, del SKU, porque los SKU antiguos recortaban la talla (110C quedaba en 10C). La misma lógica está en la función de Supabase y en `tools/inventario/calculo.js`: si se cambia una, hay que cambiar la otra.
- **Margen y beneficio**: Shopify solo los calcula con las ventas de productos que tienen "Coste por artículo". Por eso el panel enseña qué parte de las ventas tiene coste y avisa si es menos del 80 %; en diciembre de 2026 casi ningún producto lo tenía y se iban a rellenar. El coste del pedido en Inventario usa ese mismo coste y dice cuántas variantes lo tienen.

## Pendiente
- Confirmar con la impresora cómo trata iPrint&Label la imagen compartida: escala y rojo en DK-22251.
- Confirmar la lectura con cámara de un SKU de 25 caracteres. Si falla, valorar un código de barras más corto, lo que obligaría a cambiar lo que se pone en Shopify.
