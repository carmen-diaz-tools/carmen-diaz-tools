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

// ShopifyQL dentro de una cadena GraphQL.
const q = (alias: string, shopifyql: string) =>
  `${alias}: shopifyqlQuery(query: ${JSON.stringify(shopifyql)}) { tableData { columns { name dataType } rows } parseErrors }`;

function buildQuery(clause: string, grano: string, where: string) {
  const compare = 'COMPARE TO previous_period WITH PERCENT_CHANGE';
  return `{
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

  let body: { periodo?: string; desde?: string; hasta?: string; canal?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Petición no válida' }, 400, origin);
  }

  try {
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
    let stockActual = {};
    try {
      stockActual = await stock(tablas.productos);
    } catch (err) {
      errores.push(`stock: ${(err as Error).message}`);
    }
    return json({ grano, tablas, stock: stockActual, errores, generado: new Date().toISOString() }, 200, origin);
  } catch (err) {
    const msg = (err as Error).message;
    const userError = /no válid/.test(msg);
    return json({ error: msg }, userError ? 400 : 502, origin);
  }
});
