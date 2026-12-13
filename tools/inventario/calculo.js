// Cálculos del inventario a partir de las variantes que manda la función
// "dashboard" (vista inventario): stock actual y unidades vendidas en los
// últimos N días. Sin DOM, para poder probarlo aparte.

export const AJUSTES_POR_DEFECTO = { dias: 14, minimo: 1, semanas: 4 };

// Misma lógica de tallas que la función de Supabase (supabase/functions/dashboard).
const TALLA_LETRAS = ['2XS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL'];
const PARECE_TALLA = /^(\d{1,3}[A-K]{0,2}|\d{1,2}\/\d{1,2}|[2-6]?X{0,4}[SL]|M|XS|P|G|EG|XEG|M\/L|[A-Z0-9]{1,4}\/\d{2}|Única|Unica|UNI|T\.?U\.?)$/i;

const EQUIVALE = { P: 'S', G: 'L', EG: 'XL', XEG: '2XL' };
export function ordenTalla(t) {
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

// Lo que no es talla en el título de la variante ("48 / Blanco" -> "Blanco").
function colorDe(titulo) {
  const partes = String(titulo ?? '').split(' / ').map((s) => s.trim()).filter((s) => s && !PARECE_TALLA.test(s));
  return partes.join(' / ') || '';
}

// filas: [variante, producto, título, variante, sku, marca, tipo, talla, stock, vendidas, coste]
export function variantes(filas, diasVentana) {
  return filas.map(([id, productoId, producto, variante, sku, marca, tipo, talla, stock, vendidas, coste = null]) => {
    const porDia = vendidas > 0 ? vendidas / diasVentana : 0;
    return {
      id, productoId, producto: producto || 'Sin nombre', variante: variante || '', sku: sku || '',
      marca: marca || 'Sin marca', tipo: tipo || 'Sin tipo', talla, color: colorDe(variante),
      stock, vendidas, porDia, coste,
      // Días hasta agotarse al ritmo actual (null si no se vende).
      diasQuedan: porDia > 0 ? Math.max(0, stock) / porDia : null,
    };
  });
}

// Unidades a pedir para cubrir N semanas al ritmo actual (mínimo 1 si está en la lista).
export function aPedir(v, semanas) {
  return Math.max(1, Math.ceil(v.porDia * semanas * 7 - Math.max(0, v.stock)));
}

export function analizar(lista, ajustes) {
  const { dias, minimo } = ajustes;
  const acabando = lista
    .filter((v) => v.stock > 0 && v.vendidas > 0 && (v.diasQuedan < dias || v.stock <= minimo))
    .sort((a, b) => a.diasQuedan - b.diasQuedan || b.vendidas - a.vendidas);
  const agotados = lista
    .filter((v) => v.stock <= 0 && v.vendidas > 0)
    .sort((a, b) => b.vendidas - a.vendidas);
  const negativos = lista.filter((v) => v.stock < 0).sort((a, b) => a.stock - b.stock);
  return { acabando, agotados, negativos, rotas: tallasRotas(lista) };
}

// Modelos (producto + color) a los que les falta una talla intermedia:
// una talla a 0 con tallas con stock por debajo y por encima.
export function tallasRotas(lista) {
  const grupos = new Map();
  for (const v of lista) {
    if (!v.talla || v.talla === 'Única' || ordenTalla(v.talla) === 10000) continue;
    const k = `${v.productoId}|${v.color}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(v);
  }
  const out = [];
  for (const vs of grupos.values()) {
    if (vs.length < 3) continue;
    vs.sort((a, b) => ordenTalla(a.talla) - ordenTalla(b.talla));
    const conStock = vs.map((v) => v.stock > 0);
    const primera = conStock.indexOf(true);
    const ultima = conStock.lastIndexOf(true);
    if (primera < 0) continue;
    const faltan = vs.filter((v, i) => i > primera && i < ultima && !conStock[i]);
    if (!faltan.length) continue;
    out.push({
      producto: vs[0].producto,
      marca: vs[0].marca,
      tipo: vs[0].tipo,
      color: vs[0].color,
      tallas: vs.map((v) => ({ talla: v.talla, stock: v.stock })),
      faltan,
      vendidas: vs.reduce((s, v) => s + v.vendidas, 0),
    });
  }
  // Primero las que faltan y se venden, luego los modelos que más se venden.
  return out.sort((a, b) =>
    b.faltan.reduce((s, v) => s + v.vendidas, 0) - a.faltan.reduce((s, v) => s + v.vendidas, 0) || b.vendidas - a.vendidas);
}

// Texto del pedido, agrupado por marca, para copiar y mandar al proveedor.
export function textoPedido(items, semanas) {
  const porMarca = new Map();
  for (const v of items) {
    if (!porMarca.has(v.marca)) porMarca.set(v.marca, []);
    porMarca.get(v.marca).push(v);
  }
  const bloques = [...porMarca.entries()].sort(([a], [b]) => a.localeCompare(b, 'es')).map(([marca, vs]) => {
    const lineas = vs
      .sort((a, b) => a.producto.localeCompare(b.producto, 'es') || ordenTalla(a.talla ?? '') - ordenTalla(b.talla ?? ''))
      .map((v) => `- ${v.producto}${v.variante ? ` · ${v.variante}` : ''}${v.sku ? ` (${v.sku})` : ''}: ${aPedir(v, semanas)} ud.`);
    return `${marca}\n${lineas.join('\n')}`;
  });
  return `Pedido para ${semanas} semanas\n\n${bloques.join('\n\n')}`;
}

// Coste estimado de un pedido con el coste por artículo de Shopify.
export function costePedido(items, semanas) {
  let total = 0;
  let conCoste = 0;
  for (const v of items) {
    if (v.coste > 0) {
      total += v.coste * aPedir(v, semanas);
      conCoste++;
    }
  }
  return { total, conCoste, variantes: items.length };
}
