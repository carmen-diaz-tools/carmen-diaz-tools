// Función de Supabase "dashboard": datos de ventas y sesiones de Shopify para
// la herramienta Dashboards.
//
// - La clave de Shopify (client id + secret de la app del Dev Dashboard) vive
//   en los secretos de Supabase, nunca en la app ni en el repo.
// - Solo contesta a quien tiene sesión con la cuenta de la tienda.
// - No acepta consultas libres: la app elige periodo y canal, y las consultas
//   ShopifyQL se montan aquí a partir de una lista cerrada.
//
// Secretos necesarios: SHOPIFY_SHOP (xxxx.myshopify.com), SHOPIFY_CLIENT_ID,
// SHOPIFY_CLIENT_SECRET. SUPABASE_URL y SUPABASE_ANON_KEY los pone Supabase.

const SHOP = Deno.env.get('SHOPIFY_SHOP') ?? '';
const CLIENT_ID = Deno.env.get('SHOPIFY_CLIENT_ID') ?? '';
const CLIENT_SECRET = Deno.env.get('SHOPIFY_CLIENT_SECRET') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const API_VERSION = '2026-10';

const ALLOWED_ORIGINS = [/^https:\/\/carmen-diaz-tools\.github\.io$/, /^http:\/\/localhost(:\d+)?$/];

function cors(origin: string | null): Record<string, string> {
  const ok = origin && ALLOWED_ORIGINS.some((r) => r.test(origin));
  return {
    'Access-Control-Allow-Origin': ok ? origin! : 'https://carmen-diaz-tools.github.io',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// ---------- Sesión de la tienda (Supabase Auth)
async function isStoreUser(authorization: string | null): Promise<boolean> {
  if (!authorization?.startsWith('Bearer ')) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: authorization },
  });
  return r.ok;
}

// ---------- Token de Shopify (client credentials, dura 24 h)
let cached: { token: string; expires: number } | null = null;
async function shopifyToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 5 * 60_000) return cached.token;
  const r = await fetch(`https://${SHOP}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: CLIENT_ID, client_secret: CLIENT_SECRET }),
  });
  if (!r.ok) throw new Error(`Shopify no da acceso (${r.status})`);
  const d = await r.json();
  cached = { token: d.access_token, expires: Date.now() + (d.expires_in ?? 86399) * 1000 };
  return cached.token;
}

async function shopifyGraphql(query: string) {
  const r = await fetch(`https://${SHOP}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await shopifyToken() },
    body: JSON.stringify({ query }),
  });
  if (r.status === 401) cached = null;
  if (!r.ok) throw new Error(`Shopify ha fallado (${r.status})`);
  const d = await r.json();
  if (d.errors?.length) throw new Error(d.errors.map((e: { message: string }) => e.message).join(' · '));
  return d.data;
}

// ---------- Periodo y canal (lista cerrada)
const PERIODOS: Record<string, { clause: string; grano: string }> = {
  ult7: { clause: 'SINCE -6d UNTIL today', grano: 'day' },
  ult30: { clause: 'SINCE -29d UNTIL today', grano: 'day' },
  mes_actual: { clause: 'DURING this_month', grano: 'day' },
  mes_anterior: { clause: 'DURING last_month', grano: 'day' },
  ult90: { clause: 'SINCE -89d UNTIL today', grano: 'week' },
  este_anio: { clause: 'DURING this_year', grano: 'week' },
  anio_anterior: { clause: 'DURING last_year', grano: 'month' },
};

const CANALES: Record<string, string> = {
  todos: '',
  pos: "WHERE sales_channel = 'Point of Sale'",
  online: "WHERE sales_channel = 'Online Store'",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function periodo(p: { periodo?: string; desde?: string; hasta?: string }) {
  if (p.periodo === 'personalizado') {
    const { desde, hasta } = p;
    if (!desde || !hasta || !ISO_DATE.test(desde) || !ISO_DATE.test(hasta)) throw new Error('Fechas no válidas');
    const dias = (Date.parse(hasta) - Date.parse(desde)) / 864e5;
    if (!(dias >= 0) || dias > 3 * 366) throw new Error('El rango de fechas no es válido (máximo 3 años)');
    return { clause: `SINCE ${desde} UNTIL ${hasta}`, grano: dias <= 62 ? 'day' : dias <= 400 ? 'week' : 'month' };
  }
  const found = PERIODOS[p.periodo ?? ''];
  if (!found) throw new Error('Periodo no válido');
  return found;
}

// Días que abarca el periodo (para el ritmo de venta diario). Fechas de Madrid.
function hoyMadrid() {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()).split('-').map(Number);
  return { y, m, d };
}
function diasPeriodo(p: { periodo?: string; desde?: string; hasta?: string }) {
  const { y, m, d } = hoyMadrid();
  const diasMes = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  switch (p.periodo) {
    case 'ult7': return 7;
    case 'ult30': return 30;
    case 'ult90': return 90;
    case 'mes_actual': return d;
    case 'mes_anterior': return m === 1 ? diasMes(y - 1, 12) : diasMes(y, m - 1);
    case 'este_anio': return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5) + 1;
    case 'anio_anterior': return (y - 1) % 4 === 0 ? 366 : 365;
    default: return Math.round((Date.parse(p.hasta!) - Date.parse(p.desde!)) / 864e5) + 1;
  }
}

// ---------- Tallas (misma lógica que tools/inventario/calculo.js)
const TALLA_LETRAS = ['2XS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL'];
const PARECE_TALLA = /^(\d{1,3}[A-K]{0,2}|\d{1,2}\/\d{1,2}|[2-6]?X{0,4}[SL]|M|XS|P|G|EG|XEG|M\/L|[A-Z0-9]{1,4}\/\d{2}|Única|Unica|UNI|T\.?U\.?)$/i;
// Talla de la variante: primero del título ("Negro / 100C"), porque los SKU
// antiguos recortaban la talla (110C -> 10C); si no, del SKU (4.º tramo).
function talla(sku: string | null, titulo: string | null): string | null {
  let t: string | null = (titulo ?? '').split(' / ').map((s) => s.trim()).find((s) => PARECE_TALLA.test(s)) ?? null;
  if (!t) t = sku?.split('-')[3]?.replace(/^0+(?=.)/, '') ?? null;
  if (!t) return null;
  t = t.toUpperCase();
  if (/^(UNI|UNICA|ÚNICA|TU|T\.U\.)$/.test(t)) return 'Única';
  const x = t.match(/^(X{2,6})([SL])$/);
  if (x) return `${x[1].length}X${x[2]}`;
  return t;
}
const EQUIVALE: Record<string, string> = { P: 'S', G: 'L', EG: 'XL', XEG: '2XL' };
function ordenTalla(t: string): number {
  if (t === 'M/L') return 3.5;
  const i = TALLA_LETRAS.indexOf(EQUIVALE[t] ?? t);
  if (i >= 0) return i;
  const nino = t.match(/^(\d{1,2})\/\d{1,2}$/);
  if (nino) return 50 + Number(nino[1]);
  const conNumero = t.match(/^[A-Z0-9]{1,4}\/(\d{2})$/);
  if (conNumero) return 100 + Number(conNumero[1]) * 10;
  const n = t.match(/^(\d{1,3})([A-K]{0,2})$/);
  if (n) return 100 + Number(n[1]) * 10 + (n[2] ? n[2].charCodeAt(0) - 64 : 0);
  return 10000;
}

type Fila = Record<string, string | null>;
const n = (v: string | null | undefined) => Number(v ?? 0) || 0;

// Días que tarda en venderse el stock: stock medio / ventas por día.
function diasVenta(f: Fila, dias: number): number | null {
  const vendidas = n(f.inventory_units_sold);
  if (vendidas <= 0) return null;
  const medio = Math.max(0, (n(f.starting_inventory_units) + n(f.ending_inventory_units)) / 2);
  return Math.round((medio / (vendidas / dias)) * 10) / 10;
}

function rendimiento(t: Record<string, Table>, dias: number) {
  const tot = t.invTotal?.rows?.[0] ?? {};
  const grupo = (tabla: Table | undefined, campo: string) =>
    (tabla?.rows ?? []).filter((f) => n(f.inventory_units_sold) > 0).map((f) => ({
      nombre: f[campo] || null,
      marca: f.product_vendor ?? null,
      vendidas: n(f.inventory_units_sold),
      stock: n(f.ending_inventory_units),
      dias: diasVenta(f, dias),
    }));

  const productos = grupo(t.invProductos, 'product_title');
  // "Se venden rápido": al menos 3 unidades vendidas, ordenados por menos días.
  const rapidos = productos.filter((p) => p.vendidas >= 3 && p.dias !== null).sort((a, b) => a.dias! - b.dias!).slice(0, 15);

  // Tallas más vendidas por tipo de producto.
  const porTipo = new Map<string, Map<string, { vendidas: number; stock: number }>>();
  for (const f of t.invTallas?.rows ?? []) {
    const tl = talla(f.product_variant_sku, f.product_variant_title);
    if (!tl || tl === 'Única') continue;
    const tipo = f.product_type || 'Sin tipo';
    if (!porTipo.has(tipo)) porTipo.set(tipo, new Map());
    const m = porTipo.get(tipo)!;
    const a = m.get(tl) ?? { vendidas: 0, stock: 0 };
    a.vendidas += n(f.inventory_units_sold);
    a.stock += Math.max(0, n(f.ending_inventory_units));
    m.set(tl, a);
  }
  const tallas = [...porTipo.entries()]
    .map(([tipo, m]) => ({
      tipo,
      vendidas: [...m.values()].reduce((s, x) => s + x.vendidas, 0),
      tallas: [...m.entries()].map(([talla, x]) => ({ talla, ...x })).sort((a, b) => ordenTalla(a.talla) - ordenTalla(b.talla)),
    }))
    .filter((x) => x.vendidas > 0)
    .sort((a, b) => b.vendidas - a.vendidas)
    .slice(0, 6);

  return {
    dias,
    total: {
      vendidas: n(tot.inventory_units_sold),
      stock: n(tot.ending_inventory_units),
      ritmo: tot.sell_through_rate === null || tot.sell_through_rate === undefined ? null : n(tot.sell_through_rate),
      dias: diasVenta(tot, dias),
      valorCoste: n(tot.ending_inventory_value),
      valorVenta: n(tot.ending_inventory_retail_value),
    },
    rapidos,
    marcas: grupo(t.invMarcas, 'product_vendor'),
    tipos: grupo(t.invTipos, 'product_type'),
    parado: (t.invParado?.rows ?? []).map((f) => ({ nombre: f.product_title, marca: f.product_vendor, stock: n(f.ending_inventory_units), valor: n(f.ending_inventory_retail_value) })),
    tallas,
  };
}

// Coste por artículo (Admin API) de unas variantes, de 250 en 250.
async function costesUnitarios(ids: (string | null)[]) {
  const validos = ids.filter((id): id is string => !!id && /^\d+$/.test(id));
  const out: Record<string, number> = {};
  for (let i = 0; i < validos.length; i += 250) {
    const trozo = validos.slice(i, i + 250).map((id) => `gid://shopify/ProductVariant/${id}`);
    const data = await shopifyGraphql(`{ nodes(ids: ${JSON.stringify(trozo)}) { ... on ProductVariant { id inventoryItem { unitCost { amount } } } } }`);
    for (const nd of data.nodes ?? []) {
      const c = nd?.inventoryItem?.unitCost?.amount;
      if (nd?.id && c !== undefined && c !== null && Number(c) > 0) out[nd.id.split('/').pop()] = Number(c);
    }
  }
  return out;
}

// ---------- Vista de inventario: todas las variantes activas con stock y ventas de 60 días.
const DIAS_INVENTARIO = 60;
async function inventario() {
  const data = await shopifyGraphql(`{
    ${q('v', `FROM inventory SHOW ending_inventory_units, inventory_units_sold ${ACTIVOS} GROUP BY product_id, product_variant_id, product_title, product_variant_title, product_variant_sku, product_vendor, product_type SINCE -${DIAS_INVENTARIO - 1}d UNTIL today LIMIT 10000`)}
  }`);
  const t = data?.v as { tableData: Table | null; parseErrors: string[] };
  if (t?.parseErrors?.length) throw new Error(t.parseErrors.join(', '));
  const filasRaw = t?.tableData?.rows ?? [];
  const costes = await costesUnitarios(filasRaw.filter((f) => n(f.inventory_units_sold) > 0).map((f) => f.product_variant_id));
  // Filas compactas: [variante, producto, título, variante, sku, marca, tipo, talla, stock, vendidas, coste]
  const filas = filasRaw.map((f) => [
    f.product_variant_id, f.product_id, f.product_title, f.product_variant_title, f.product_variant_sku,
    f.product_vendor, f.product_type, talla(f.product_variant_sku, f.product_variant_title),
    n(f.ending_inventory_units), n(f.inventory_units_sold), costes[f.product_variant_id ?? ''] ?? null,
  ]);
  return { dias: DIAS_INVENTARIO, filas, generado: new Date().toISOString() };
}

// ShopifyQL dentro de una cadena GraphQL.
const q = (alias: string, shopifyql: string) =>
  `${alias}: shopifyqlQuery(query: ${JSON.stringify(shopifyql)}) { tableData { columns { name dataType } rows } parseErrors }`;

// Stock: solo productos activos; no depende del canal (el stock es uno).
const ACTIVOS = "WHERE product_status = 'ACTIVE'";
const INV = 'starting_inventory_units, ending_inventory_units, inventory_units_sold';

function buildQuery(clause: string, grano: string, where: string) {
  const compare = 'COMPARE TO previous_period WITH PERCENT_CHANGE';
  return `{
    ${q('invTotal', `FROM inventory SHOW ${INV}, sell_through_rate, ending_inventory_value, ending_inventory_retail_value ${ACTIVOS} ${clause}`)}
    ${q('margen', `FROM sales SHOW net_sales, gross_profit, net_sales_with_cost_recorded ${where} ${clause} ${compare}`)}
    ${q('margenMarcas', `FROM sales SHOW gross_profit, net_sales_with_cost_recorded ${where} GROUP BY product_vendor ${clause} HAVING net_sales_with_cost_recorded > 0 ORDER BY gross_profit DESC LIMIT 10`)}
    ${q('margenTipos', `FROM sales SHOW gross_profit, net_sales_with_cost_recorded ${where} GROUP BY product_type ${clause} HAVING net_sales_with_cost_recorded > 0 ORDER BY gross_profit DESC LIMIT 10`)}
    ${q('margenProductos', `FROM sales SHOW gross_profit, net_sales_with_cost_recorded, net_items_sold ${where} GROUP BY product_id, product_title ${clause} HAVING net_sales_with_cost_recorded > 0 ORDER BY gross_profit DESC LIMIT 10`)}
    ${q('invProductos', `FROM inventory SHOW ${INV} ${ACTIVOS} GROUP BY product_id, product_title, product_vendor ${clause} ORDER BY inventory_units_sold DESC LIMIT 2000`)}
    ${q('invMarcas', `FROM inventory SHOW ${INV} ${ACTIVOS} GROUP BY product_vendor ${clause} ORDER BY inventory_units_sold DESC LIMIT 15`)}
    ${q('invTipos', `FROM inventory SHOW ${INV} ${ACTIVOS} GROUP BY product_type ${clause} ORDER BY inventory_units_sold DESC LIMIT 15`)}
    ${q('invTallas', `FROM inventory SHOW inventory_units_sold, ending_inventory_units ${ACTIVOS} GROUP BY product_type, product_variant_sku, product_variant_title ${clause} LIMIT 5000`)}
    ${q('invParado', `FROM inventory SHOW ending_inventory_units, ending_inventory_retail_value, inventory_units_sold ${ACTIVOS} GROUP BY product_id, product_title, product_vendor SINCE -89d UNTIL today HAVING inventory_units_sold = 0 AND ending_inventory_units > 0 ORDER BY ending_inventory_retail_value DESC LIMIT 15`)}
    ${q('resumen', `FROM sales SHOW total_sales, orders, average_order_value, net_items_sold ${where} ${clause} ${compare}`)}
    ${q('desglose', `FROM sales SHOW gross_sales, discounts, returns, net_sales, total_sales ${where} ${clause}`)}
    ${q('ventasTiempo', `FROM sales SHOW total_sales ${where} GROUP BY sales_channel TIMESERIES ${grano} ${clause} ORDER BY ${grano} ASC`)}
    ${q('canales', `FROM sales SHOW total_sales, orders GROUP BY sales_channel ${clause} ORDER BY total_sales DESC`)}
    ${q('productos', `FROM sales SHOW net_items_sold, total_sales ${where} GROUP BY product_id, product_title ${clause} ORDER BY net_items_sold DESC LIMIT 20`)}
    ${q('marcas', `FROM sales SHOW total_sales, net_items_sold ${where} GROUP BY product_vendor ${clause} ORDER BY total_sales DESC LIMIT 10`)}
    ${q('tipos', `FROM sales SHOW total_sales, net_items_sold ${where} GROUP BY product_type ${clause} ORDER BY total_sales DESC LIMIT 10`)}
    ${q('diaSemana', `FROM sales SHOW total_sales, orders ${where} GROUP BY day_of_week ${clause}`)}
    ${q('hora', `FROM sales SHOW total_sales, orders ${where} GROUP BY hour_of_day ${clause}`)}
    ${q('sesiones', `FROM sessions SHOW sessions, conversion_rate ${clause} ${compare}`)}
    ${q('sesionesTiempo', `FROM sessions SHOW sessions TIMESERIES ${grano} ${clause} ORDER BY ${grano} ASC`)}
    ${q('sesionesOrigen', `FROM sessions SHOW sessions GROUP BY referrer_source ${clause} ORDER BY sessions DESC LIMIT 8`)}
    ${q('sesionesDispositivo', `FROM sessions SHOW sessions, conversion_rate GROUP BY session_device_type ${clause} ORDER BY sessions DESC`)}
  }`;
}

type Table = { columns: { name: string; dataType: string }[]; rows: Record<string, string | null>[] };

// Stock actual de los productos más vendidos (Admin API).
async function stock(productos: Table | undefined) {
  const ids = (productos?.rows ?? []).map((r) => r.product_id).filter((id): id is string => !!id && /^\d+$/.test(id));
  if (!ids.length) return {};
  const data = await shopifyGraphql(`{
    nodes(ids: ${JSON.stringify(ids.map((id) => `gid://shopify/Product/${id}`))}) {
      ... on Product { id totalInventory tracksInventory }
    }
  }`);
  const out: Record<string, number | null> = {};
  for (const n of data.nodes ?? []) {
    if (n?.id) out[n.id.split('/').pop()] = n.tracksInventory ? n.totalInventory : null;
  }
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405, origin);

  if (!(await isStoreUser(req.headers.get('Authorization')))) {
    return json({ error: 'Sesión no válida: conecta el móvil con la tienda' }, 401, origin);
  }

  let body: { vista?: string; periodo?: string; desde?: string; hasta?: string; canal?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Petición no válida' }, 400, origin);
  }

  try {
    if (body.vista === 'inventario') return json(await inventario(), 200, origin);

    const { clause, grano } = periodo(body);
    const where = CANALES[body.canal ?? 'todos'];
    if (where === undefined) throw new Error('Canal no válido');

    const data = await shopifyGraphql(buildQuery(clause, grano, where));
    const tablas: Record<string, Table> = {};
    const errores: string[] = [];
    for (const [k, v] of Object.entries(data ?? {})) {
      const t = v as { tableData: Table | null; parseErrors: string[] };
      if (t?.parseErrors?.length) errores.push(`${k}: ${t.parseErrors.join(', ')}`);
      if (t?.tableData) tablas[k] = t.tableData;
    }
    let rend = null;
    try {
      rend = rendimiento(tablas, diasPeriodo(body));
    } catch (err) {
      errores.push(`rendimiento: ${(err as Error).message}`);
    }
    for (const k of ['invTotal', 'invProductos', 'invMarcas', 'invTipos', 'invTallas', 'invParado']) delete tablas[k];
    let stockActual = {};
    try {
      stockActual = await stock(tablas.productos);
    } catch (err) {
      errores.push(`stock: ${(err as Error).message}`);
    }
    return json({ grano, tablas, stock: stockActual, rendimiento: rend, errores, generado: new Date().toISOString() }, 200, origin);
  } catch (err) {
    const msg = (err as Error).message;
    const userError = /no válid/.test(msg);
    return json({ error: msg }, userError ? 400 : 502, origin);
  }
});
