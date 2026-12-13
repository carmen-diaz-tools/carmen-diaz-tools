// Dashboards: cómo van las ventas, con datos de Shopify.
//
// La app no habla con Shopify directamente: llama a la función "dashboard" de
// Supabase con la sesión de la tienda, y es esa función la que tiene la clave
// de Shopify. Aquí solo se eligen periodo y canal y se dibujan los datos.
import { hasSession, isConfigured, callFunction } from '../../app/js/supabase.js';
import { load, save } from '../../app/js/storage.js';
import { loadStyles } from '../../app/js/ui.js';
import { lineChart, columnChart, barList, splitBar, dataTable, hideTip } from './charts.js';

const FILTROS_KEY = 'dashboards-filtros';

// Color = canal (siempre el mismo, aunque cambie el filtro).
const COLOR = { pos: '#257de0', online: '#f47230', otros: '#8f8a82', stock: '#00b894' };
const CANAL_NOMBRE = { 'Point of Sale': 'Tienda física', 'Online Store': 'Online' };
const CANAL_ID = { 'Point of Sale': 'pos', 'Online Store': 'online' };

const PERIODOS = [
  ['ult7', 'Últimos 7 días'],
  ['ult30', 'Últimos 30 días'],
  ['mes_actual', 'Este mes'],
  ['mes_anterior', 'Mes anterior'],
  ['ult90', 'Últimos 90 días'],
  ['este_anio', 'Este año'],
  ['anio_anterior', 'Año anterior'],
  ['personalizado', 'Elegir fechas'],
];
const CANALES = [
  ['todos', 'Todos'],
  ['pos', 'Tienda física'],
  ['online', 'Online'],
];

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DIAS_CORTO = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const ORIGEN = { direct: 'Directo', social: 'Redes sociales', search: 'Buscadores', email: 'Email', unknown: 'Desconocido', other: 'Otros' };
const DISPOSITIVO = { mobile: 'Móvil', desktop: 'Ordenador', tablet: 'Tablet', other: 'Otros' };

// ---------- Formatos
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const eurCorto = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
const entero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
const fEur = (v) => eur.format(v);
const fEurEje = (v) => (Math.abs(v) >= 1000 ? eurCorto.format(v) : eur.format(v).replace(/,00(?=\s)/, ''));
const fEnt = (v) => entero.format(v);
const fPct = (v, dec = 1) => `${(v * 100).toLocaleString('es-ES', { maximumFractionDigits: dec })} %`;
const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);

function fecha(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d || 1);
}
function etiquetasTiempo(keys, grano) {
  const corta = (k) => {
    const d = fecha(k);
    if (grano === 'month') return d.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '');
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  const larga = (k) => {
    const d = fecha(k);
    if (grano === 'month') return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    const txt = d.toLocaleDateString('es-ES', { weekday: grano === 'day' ? 'long' : undefined, day: 'numeric', month: 'long', year: 'numeric' });
    return grano === 'week' ? `Semana del ${txt}` : txt.charAt(0).toUpperCase() + txt.slice(1);
  };
  return { labels: keys.map(corta), fullLabels: keys.map(larga) };
}
function hoyISO(offsetDias = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Piezas de HTML
function seccion(id, titulo, nota = '') {
  return `
    <section class="tarjeta dash-seccion" data-sec="${id}">
      <header class="dash-cabecera"><h2>${titulo}</h2>${nota ? `<span class="ayuda">${nota}</span>` : ''}</header>
      <div class="dash-cuerpo" data-cuerpo></div>
    </section>`;
}

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// Cifra grande con su variación frente al periodo anterior.
// cambio: % (ya multiplicado por 100) o null si no hay datos del periodo anterior.
function cifra(titulo, valor, cambio, anterior) {
  const t = h('div', 'dash-cifra');
  t.append(h('span', 'dash-cifra-titulo', titulo), h('strong', 'dash-cifra-valor', valor));
  if (cambio === undefined) return t;
  const d = h('span', 'dash-delta');
  if (cambio === null || !Number.isFinite(cambio)) {
    d.textContent = 'Sin datos del periodo anterior';
    d.classList.add('neutro');
  } else {
    const sube = cambio > 0.05;
    const baja = cambio < -0.05;
    d.classList.add(sube ? 'sube' : baja ? 'baja' : 'neutro');
    const pct = Math.abs(cambio) >= 100 ? entero.format(Math.abs(cambio)) : Math.abs(cambio).toLocaleString('es-ES', { maximumFractionDigits: 1 });
    d.textContent = `${sube ? '▲' : baja ? '▼' : '='} ${sube ? '+' : baja ? '−' : ''}${pct} %`;
    if (anterior !== undefined) d.append(h('span', 'dash-delta-antes', ` · antes ${anterior}`));
  }
  t.append(d);
  return t;
}

function vacio(texto = 'No hay datos en este periodo.') {
  return h('p', 'dash-vacio', texto);
}

function subtitulo(texto) {
  return h('h3', 'dash-subtitulo', texto);
}

// ---------- Montaje
export async function mount(container) {
  loadStyles('tools/dashboards/dashboards.css');

  if (!isConfigured() || !hasSession()) {
    container.innerHTML = `
      <div class="tarjeta">
        <p>Para ver los dashboards este móvil tiene que estar conectado con la cuenta de la tienda.</p>
        <a class="btn btn-primario" href="#/">Ir al inicio para conectar</a>
      </div>`;
    return;
  }

  const guardado = load(FILTROS_KEY, {});
  const filtros = {
    periodo: PERIODOS.some(([id]) => id === guardado.periodo) ? guardado.periodo : 'ult30',
    canal: CANALES.some(([id]) => id === guardado.canal) ? guardado.canal : 'todos',
    desde: guardado.desde ?? hoyISO(-29),
    hasta: guardado.hasta ?? hoyISO(),
  };

  container.innerHTML = `
    <div class="dashboards">
      <div class="dash-filtros tarjeta">
        <div class="campo">
          <span class="etiqueta-campo" id="lblPeriodo">Periodo</span>
          <div class="chips dash-chips" role="group" aria-labelledby="lblPeriodo" data-grupo="periodo">
            ${PERIODOS.map(([id, txt]) => `<button type="button" class="chip" data-valor="${id}" aria-pressed="false">${txt}</button>`).join('')}
          </div>
        </div>
        <div class="fila dash-fechas" data-fechas hidden>
          <div class="campo"><label for="dashDesde">Desde</label><input id="dashDesde" type="date"></div>
          <div class="campo"><label for="dashHasta">Hasta</label><input id="dashHasta" type="date"></div>
        </div>
        <div class="campo">
          <span class="etiqueta-campo" id="lblCanal">Canal de venta</span>
          <div class="chips dash-chips" role="group" aria-labelledby="lblCanal" data-grupo="canal">
            ${CANALES.map(([id, txt]) => `<button type="button" class="chip" data-valor="${id}" aria-pressed="false">${txt}</button>`).join('')}
          </div>
        </div>
        <div class="dash-estado">
          <span class="ayuda" data-estado></span>
          <button type="button" class="btn btn-secundario dash-recargar" data-recargar>Actualizar</button>
        </div>
        <div class="mensajes" data-msg role="alert"></div>
      </div>

      <div class="dash-paneles" data-paneles>
        ${seccion('sesiones', 'Sesiones en la tienda online', 'Visitas a la web; no depende del canal elegido')}
        ${seccion('ventas', 'Ventas')}
        ${seccion('productos', 'Productos más vendidos')}
        ${seccion('rendimiento', 'Rendimiento de productos', 'Stock de productos activos; no depende del canal elegido')}
        ${seccion('margen', 'Margen y beneficio', 'Solo cuenta las ventas de productos con el coste puesto en Shopify')}
        ${seccion('marcas', 'Ventas por marca y por tipo de producto')}
        ${seccion('cuando', '¿Cuándo se vende?')}
        ${seccion('desglose', 'Descuentos y devoluciones')}
      </div>
    </div>`;

  const $ = (s) => container.querySelector(s);
  const paneles = $('[data-paneles]');
  const estado = $('[data-estado]');
  const msg = $('[data-msg]');
  const desde = $('#dashDesde');
  const hasta = $('#dashHasta');
  desde.value = filtros.desde;
  hasta.value = filtros.hasta;
  desde.max = hasta.max = hoyISO();

  let datos = null;
  let peticion = 0;
  let verTodosProductos = false;
  const cache = new Map();

  function pintarFiltros() {
    for (const grupo of ['periodo', 'canal']) {
      container.querySelectorAll(`[data-grupo="${grupo}"] .chip`).forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.valor === filtros[grupo]));
      });
    }
    $('[data-fechas]').hidden = filtros.periodo !== 'personalizado';
  }

  function clave() {
    const { periodo, canal } = filtros;
    return periodo === 'personalizado' ? `${periodo}|${canal}|${filtros.desde}|${filtros.hasta}` : `${periodo}|${canal}`;
  }

  async function cargar({ forzar = false } = {}) {
    save(FILTROS_KEY, filtros);
    const k = clave();
    msg.innerHTML = '';
    if (!forzar && cache.has(k)) {
      datos = cache.get(k);
      pintar();
      return;
    }
    const mia = ++peticion;
    paneles.classList.add('cargando');
    paneles.setAttribute('aria-busy', 'true');
    estado.textContent = 'Cargando datos de Shopify…';
    try {
      const body = { periodo: filtros.periodo, canal: filtros.canal };
      if (filtros.periodo === 'personalizado') Object.assign(body, { desde: filtros.desde, hasta: filtros.hasta });
      const d = await callFunction('dashboard', body);
      if (mia !== peticion) return;
      cache.set(k, d);
      datos = d;
      pintar();
    } catch (err) {
      if (mia !== peticion) return;
      estado.textContent = '';
      const texto = err.status === 401
        ? 'La sesión de este móvil ha caducado: vuelve al inicio y conéctalo otra vez.'
        : err.name === 'TimeoutError' || err.name === 'AbortError'
          ? 'Shopify está tardando demasiado. Prueba otra vez en un momento.'
          : err instanceof TypeError
            ? 'Sin conexión a internet.'
            : `No se han podido cargar los datos: ${err.message}`;
      msg.replaceChildren(h('span', 'error', texto));
      if (!datos) paneles.querySelectorAll('[data-cuerpo]').forEach((c) => c.replaceChildren(vacio('—')));
    } finally {
      if (mia === peticion) {
        paneles.classList.remove('cargando');
        paneles.removeAttribute('aria-busy');
      }
    }
  }

  function pintar() {
    if (!datos) return;
    hideTip();
    const hora = new Date(datos.generado).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    estado.textContent = `Datos de Shopify de las ${hora}`;
    if (datos.errores?.length) console.warn('Dashboards:', datos.errores);
    const t = datos.tablas ?? {};
    const panel = (id, fn) => {
      const cuerpo = paneles.querySelector(`[data-sec="${id}"] [data-cuerpo]`);
      cuerpo.replaceChildren();
      try {
        fn(cuerpo, t);
      } catch (err) {
        console.error(err);
        cuerpo.replaceChildren(vacio('No se ha podido dibujar este panel.'));
      }
    };
    panel('sesiones', pintarSesiones);
    panel('ventas', pintarVentas);
    panel('productos', pintarProductos);
    panel('rendimiento', pintarRendimiento);
    panel('margen', pintarMargen);
    panel('marcas', pintarMarcas);
    panel('cuando', pintarCuando);
    panel('desglose', pintarDesglose);
  }

  // ---------- Paneles
  function pintarSesiones(c, t) {
    const r = t.sesiones?.rows?.[0];
    if (!r) return c.append(vacio('Shopify no ha devuelto datos de sesiones.'));
    const cifras = h('div', 'dash-cifras');
    cifras.append(
      cifra('Sesiones', fEnt(num(r.sessions)), pct(r.percent_change_sessions__previous_period), fEnt(num(r.comparison_sessions__previous_period))),
      cifra('Conversión', fPct(num(r.conversion_rate), 2), pct(r.percent_change_conversion_rate__previous_period), fPct(num(r.comparison_conversion_rate__previous_period), 2)),
    );
    c.append(cifras);

    const st = t.sesionesTiempo?.rows ?? [];
    if (st.length) {
      const g = datos.grano;
      const keys = st.map((x) => x[g]);
      const values = st.map((x) => num(x.sessions));
      const graf = h('div', 'dash-grafica');
      c.append(graf);
      lineChart(graf, { ...etiquetasTiempo(keys, g), series: [{ name: 'Sesiones', color: COLOR.online, values }], format: (v) => `${fEnt(v)} sesiones`, axisFormat: fEnt, ariaLabel: 'Sesiones en el tiempo' });
      c.append(dataTable(['Fecha', 'Sesiones'], keys.map((k, i) => [etiquetasTiempo([k], g).fullLabels[0], fEnt(values[i])])));
    }

    const dos = h('div', 'dash-dos');
    const origen = (t.sesionesOrigen?.rows ?? []).filter((x) => num(x.sessions) > 0);
    const disp = (t.sesionesDispositivo?.rows ?? []).filter((x) => num(x.sessions) > 0);
    if (origen.length) {
      const b = h('div');
      const l = h('div');
      b.append(subtitulo('De dónde llegan'), l);
      barList(l, { items: origen.map((x) => ({ name: ORIGEN[x.referrer_source] ?? x.referrer_source ?? 'Desconocido', value: num(x.sessions) })), color: COLOR.online, format: (v) => fEnt(v) });
      dos.append(b);
    }
    if (disp.length) {
      const b = h('div');
      const l = h('div');
      b.append(subtitulo('Desde qué dispositivo'), l);
      barList(l, { items: disp.map((x) => ({ name: DISPOSITIVO[x.session_device_type] ?? x.session_device_type ?? 'Otros', value: num(x.sessions), detail: `Conversión ${fPct(num(x.conversion_rate), 2)}` })), color: COLOR.online, format: (v) => fEnt(v) });
      dos.append(b);
    }
    if (dos.childElementCount) c.append(dos);
  }

  function pintarVentas(c, t) {
    const r = t.resumen?.rows?.[0];
    if (!r) return c.append(vacio());
    const cifras = h('div', 'dash-cifras');
    cifras.append(
      cifra('Ventas totales', fEur(num(r.total_sales)), pct(r.percent_change_total_sales__previous_period), fEur(num(r.comparison_total_sales__previous_period))),
      cifra('Pedidos', fEnt(num(r.orders)), pct(r.percent_change_orders__previous_period), fEnt(num(r.comparison_orders__previous_period))),
      cifra('Ticket medio', fEur(num(r.average_order_value)), pct(r.percent_change_average_order_value__previous_period), fEur(num(r.comparison_average_order_value__previous_period))),
      cifra('Artículos vendidos', fEnt(num(r.net_items_sold)), pct(r.percent_change_net_items_sold__previous_period), fEnt(num(r.comparison_net_items_sold__previous_period))),
    );
    c.append(cifras);

    // Evolución por canal
    const rows = t.ventasTiempo?.rows ?? [];
    const g = datos.grano;
    const keys = [...new Set(rows.map((x) => x[g]))];
    const porCanal = new Map();
    for (const x of rows) {
      if (!x.sales_channel) continue;
      const id = CANAL_ID[x.sales_channel] ?? 'otros';
      if (!porCanal.has(id)) porCanal.set(id, new Map());
      const m = porCanal.get(id);
      m.set(x[g], (m.get(x[g]) ?? 0) + num(x.total_sales));
    }
    const orden = filtros.canal === 'todos' ? ['pos', 'online', ...(porCanal.has('otros') ? ['otros'] : [])] : [filtros.canal];
    const nombres = { pos: 'Tienda física', online: 'Online', otros: 'Otros canales' };
    const series = orden.map((id) => ({ name: nombres[id], color: COLOR[id], values: keys.map((k) => porCanal.get(id)?.get(k) ?? 0) }));
    if (keys.length) {
      c.append(subtitulo(filtros.canal === 'todos' ? 'Evolución por canal' : `Evolución · ${nombres[filtros.canal]}`));
      const graf = h('div', 'dash-grafica');
      c.append(graf);
      const et = etiquetasTiempo(keys, g);
      lineChart(graf, { ...et, series, format: fEur, axisFormat: fEurEje, ariaLabel: 'Ventas en el tiempo' });
      c.append(dataTable(['Fecha', ...series.map((s) => s.name)], keys.map((k, i) => [et.fullLabels[i], ...series.map((s) => fEur(s.values[i]))])));
    }

    // Reparto entre canales (siempre con todos los canales, para comparar)
    const canales = (t.canales?.rows ?? []).filter((x) => x.sales_channel && num(x.total_sales) > 0);
    if (canales.length) {
      const agrupado = new Map();
      for (const x of canales) {
        const id = CANAL_ID[x.sales_channel] ?? 'otros';
        const a = agrupado.get(id) ?? { ventas: 0, pedidos: 0 };
        a.ventas += num(x.total_sales);
        a.pedidos += num(x.orders);
        agrupado.set(id, a);
      }
      const parts = ['pos', 'online', 'otros'].filter((id) => agrupado.has(id)).map((id) => ({ id, name: nombres[id], value: agrupado.get(id).ventas, color: COLOR[id] }));
      c.append(subtitulo('Reparto entre canales'));
      const rep = h('div', 'dash-reparto');
      c.append(rep);
      splitBar(rep, { parts, format: fEur });
      c.append(dataTable(['Canal', 'Ventas', 'Pedidos'], parts.map((p) => [p.name, fEur(p.value), fEnt(agrupado.get(p.id).pedidos)])));
    }
  }

  function pintarProductos(c, t) {
    const rows = (t.productos?.rows ?? []).filter((x) => num(x.net_items_sold) > 0);
    if (!rows.length) return c.append(vacio());
    const stock = datos.stock ?? {};
    const items = rows.map((x) => {
      const s = stock[x.product_id];
      let badge = null;
      if (s === null) badge = null;
      else if (typeof s === 'number') {
        badge = s <= 0 ? { text: 'Agotado', tipo: 'mal' } : s <= 3 ? { text: `Quedan ${s}`, tipo: 'ojo' } : { text: `Stock ${s}`, tipo: '' };
      }
      return {
        name: x.product_title || 'Venta sin producto',
        value: num(x.net_items_sold),
        detail: `${fEur(num(x.total_sales))} en ventas${typeof s === 'number' ? ` · stock ${s}` : ''}`,
        badge,
        ventas: num(x.total_sales),
        stock: s,
      };
    });
    const visibles = verTodosProductos ? items : items.slice(0, 10);
    const l = h('div');
    c.append(h('p', 'ayuda', 'Unidades vendidas (descontando devoluciones) y stock actual.'), l);
    barList(l, { items: visibles, color: filtros.canal === 'online' ? COLOR.online : COLOR.pos, format: (v) => `${fEnt(v)} ud.` });
    if (items.length > 10) {
      const b = h('button', 'btn btn-secundario dash-mas', verTodosProductos ? 'Ver solo los 10 primeros' : `Ver los ${items.length}`);
      b.type = 'button';
      b.addEventListener('click', () => {
        verTodosProductos = !verTodosProductos;
        c.replaceChildren();
        pintarProductos(c, t);
      });
      c.append(b);
    }
    c.append(dataTable(['Producto', 'Unidades', 'Ventas', 'Stock'], items.map((i) => [i.name, fEnt(i.value), fEur(i.ventas), typeof i.stock === 'number' ? fEnt(i.stock) : '—'])));
  }

  function pintarRendimiento(c) {
    const r = datos.rendimiento;
    if (!r) return c.append(vacio('Shopify no ha devuelto datos de stock.'));
    const fDias = (d) => (d === null || d === undefined ? 'sin ventas' : `${fEnt(d)} días`);
    const cifras = h('div', 'dash-cifras');
    cifras.append(
      cifra('Días en venderse el stock', r.total.dias === null ? '—' : fEnt(r.total.dias)),
      cifra('Ritmo de venta', r.total.ritmo === null ? '—' : fPct(r.total.ritmo)),
      cifra('Unidades vendidas', fEnt(r.total.vendidas)),
      cifra('Unidades en stock', fEnt(r.total.stock)),
      ...(r.total.valorVenta ? [cifra('Stock a precio de venta', fEur(r.total.valorVenta))] : []),
      ...(r.total.valorCoste ? [cifra('Stock a coste', fEur(r.total.valorCoste), undefined)] : []),
    );
    c.append(cifras, h('p', 'ayuda', `"Días en venderse" es el stock medio entre lo que se vende al día en el periodo (${r.dias} días): cuánto tarda de media en salir una prenda. Menos días es mejor. "Ritmo de venta" es qué parte del stock se ha vendido.`));

    // Se venden más rápido
    c.append(subtitulo('Se venden más rápido'));
    if (!r.rapidos.length) c.append(vacio('Ningún producto ha vendido 3 unidades o más en este periodo.'));
    else {
      const ol = h('ol', 'dash-ranking');
      for (const p of r.rapidos) {
        const li = h('li');
        li.append(h('span', 'dash-ranking-nombre', p.nombre ?? 'Sin nombre'), h('span', 'dash-ranking-dato', `${fDias(p.dias)} · ${fEnt(p.vendidas)} vendidas · stock ${fEnt(p.stock)}`));
        ol.append(li);
      }
      c.append(h('p', 'ayuda', 'Productos con 3 o más unidades vendidas, de menos a más días en venderse.'), ol);
    }

    // Días por marca y por tipo (menos es mejor)
    const dos = h('div', 'dash-dos');
    const bloque = (titulo, columna, filas) => {
      const b = h('div');
      b.append(subtitulo(titulo));
      const conDias = filas.filter((x) => x.dias !== null).sort((a, b2) => a.dias - b2.dias);
      if (!conDias.length) { b.append(vacio()); return b; }
      const l = h('div');
      b.append(l);
      barList(l, { items: conDias.map((x) => ({ name: x.nombre ?? `Sin ${columna.toLowerCase()}`, value: x.dias, detail: `${fEnt(x.vendidas)} vendidas · stock ${fEnt(x.stock)}` })), color: COLOR.stock, format: fDias });
      b.append(dataTable([columna, 'Días en venderse', 'Vendidas', 'Stock'], conDias.map((x) => [x.nombre ?? '—', fEnt(x.dias), fEnt(x.vendidas), fEnt(x.stock)])));
      return b;
    };
    dos.append(bloque('Días en venderse por marca', 'Marca', r.marcas), bloque('Días en venderse por tipo', 'Tipo', r.tipos));
    c.append(dos);

    // Tallas
    if (r.tallas.length) {
      c.append(subtitulo('Tallas que más se venden'));
      const sel = h('select', 'dash-select');
      sel.setAttribute('aria-label', 'Tipo de producto');
      r.tallas.forEach((t, i) => { const o = h('option', '', `${t.tipo} (${fEnt(t.vendidas)} vendidas)`); o.value = String(i); sel.append(o); });
      const graf = h('div', 'dash-grafica');
      const tabla = h('div');
      const dibujar = () => {
        const t = r.tallas[Number(sel.value)];
        columnChart(graf, { labels: t.tallas.map((x) => x.talla), fullLabels: t.tallas.map((x) => `Talla ${x.talla} · stock ${fEnt(x.stock)}`), values: t.tallas.map((x) => x.vendidas), color: COLOR.stock, format: (v) => `${fEnt(v)} vendidas`, axisFormat: fEnt, ariaLabel: `Unidades vendidas por talla de ${t.tipo}` });
        tabla.replaceChildren(dataTable(['Talla', 'Vendidas', 'Stock'], t.tallas.map((x) => [x.talla, fEnt(x.vendidas), fEnt(x.stock)])));
      };
      sel.addEventListener('change', dibujar);
      c.append(sel, graf, tabla);
      dibujar();
    }

    // Stock parado
    c.append(subtitulo('Stock parado: 90 días sin vender nada'));
    if (!r.parado.length) c.append(vacio('No hay productos con stock que lleven 90 días sin venderse.'));
    else {
      const l = h('div');
      c.append(h('p', 'ayuda', 'Productos con stock y ninguna venta en los últimos 90 días (no depende del periodo elegido), por valor a precio de venta.'), l);
      barList(l, { items: r.parado.map((x) => ({ name: x.nombre ?? 'Sin nombre', value: x.valor, detail: `${x.marca ?? 'Sin marca'} · ${fEnt(x.stock)} unidades` })), color: COLOR.stock, format: fEur });
      c.append(dataTable(['Producto', 'Marca', 'Unidades', 'Valor (PVP)'], r.parado.map((x) => [x.nombre ?? '—', x.marca ?? '—', fEnt(x.stock), fEur(x.valor)])));
    }
  }

  function pintarMargen(c, t) {
    const r = t.margen?.rows?.[0];
    if (!r) return c.append(vacio('Shopify no ha devuelto datos de margen.'));
    const neto = num(r.net_sales);
    const conCoste = num(r.net_sales_with_cost_recorded);
    const beneficio = num(r.gross_profit);
    if (!(conCoste > 0)) {
      c.append(vacio('Ninguna venta de este periodo tiene coste: rellena el "Coste por artículo" de los productos en Shopify y aquí saldrán el margen y el beneficio.'));
      return;
    }
    const cobertura = neto > 0 ? conCoste / neto : 0;
    const margenAnt = num(r.comparison_net_sales_with_cost_recorded__previous_period) > 0
      ? num(r.comparison_gross_profit__previous_period) / num(r.comparison_net_sales_with_cost_recorded__previous_period) : null;
    const margen = beneficio / conCoste;
    const cifras = h('div', 'dash-cifras');
    cifras.append(
      cifra('Beneficio bruto', fEur(beneficio), pct(r.percent_change_gross_profit__previous_period), fEur(num(r.comparison_gross_profit__previous_period))),
      cifra('Margen', fPct(margen), margenAnt === null ? null : (margen - margenAnt) / Math.abs(margenAnt || 1) * 100, margenAnt === null ? undefined : fPct(margenAnt)),
      cifra('Ventas con coste', fPct(cobertura, 0)),
    );
    c.append(cifras);
    c.append(h('p', cobertura < 0.8 ? 'dash-aviso' : 'ayuda', cobertura < 0.8
      ? `Solo el ${fPct(cobertura, 0)} de las ventas (${fEur(conCoste)} de ${fEur(neto)}) tiene coste: el beneficio es solo de esa parte. Irá siendo más completo según se rellenen costes.`
      : 'Beneficio bruto = ventas netas menos el coste de lo vendido. Margen = beneficio entre ventas.'));

    const color = filtros.canal === 'online' ? COLOR.online : COLOR.pos;
    const lista = (titulo, columna, tabla, campo, sinNombre) => {
      const filas = (tabla?.rows ?? []).filter((x) => num(x.net_sales_with_cost_recorded) > 0);
      const b = h('div');
      b.append(subtitulo(titulo));
      if (!filas.length) { b.append(vacio()); return b; }
      const l = h('div');
      b.append(l);
      const items = filas.map((x) => {
        const g = num(x.gross_profit);
        const m = g / num(x.net_sales_with_cost_recorded);
        return { name: x[campo] || sinNombre, value: Math.max(0, g), real: g, margen: m, ventas: num(x.net_sales_with_cost_recorded), uds: x.net_items_sold, detail: `Margen ${fPct(m)} · ventas con coste ${fEur(num(x.net_sales_with_cost_recorded))}` };
      });
      barList(l, { items, color, format: fEur });
      b.append(dataTable([columna, 'Beneficio', 'Margen', 'Ventas con coste'], items.map((i) => [i.name, fEur(i.real), fPct(i.margen), fEur(i.ventas)])));
      return b;
    };
    c.append(lista('Productos que más beneficio dejan', 'Producto', t.margenProductos, 'product_title', 'Sin nombre'));
    const dos = h('div', 'dash-dos');
    dos.append(lista('Por marca', 'Marca', t.margenMarcas, 'product_vendor', 'Sin marca'), lista('Por tipo', 'Tipo', t.margenTipos, 'product_type', 'Sin tipo'));
    c.append(dos);
  }

  function pintarMarcas(c, t) {
    const color = filtros.canal === 'online' ? COLOR.online : COLOR.pos;
    const dos = h('div', 'dash-dos');
    const bloque = (titulo, columna, tabla, campo, sinNombre) => {
      const rows = (tabla?.rows ?? []).filter((x) => num(x.total_sales) > 0);
      const b = h('div');
      b.append(subtitulo(titulo));
      if (!rows.length) {
        b.append(vacio());
        return b;
      }
      const l = h('div');
      b.append(l);
      const items = rows.map((x) => ({ name: x[campo] || sinNombre, value: num(x.total_sales), detail: `${fEnt(num(x.net_items_sold))} artículos` }));
      barList(l, { items, color, format: fEur });
      b.append(dataTable([columna, 'Ventas', 'Artículos'], rows.map((x, i) => [items[i].name, fEur(items[i].value), fEnt(num(x.net_items_sold))])));
      return b;
    };
    dos.append(bloque('Por marca', 'Marca', t.marcas, 'product_vendor', 'Sin marca'), bloque('Por tipo', 'Tipo', t.tipos, 'product_type', 'Sin tipo'));
    c.append(dos);
  }

  function pintarCuando(c, t) {
    const color = filtros.canal === 'online' ? COLOR.online : COLOR.pos;
    const dias = new Map((t.diaSemana?.rows ?? []).map((x) => [Number(x.day_of_week), x]));
    const horas = new Map((t.hora?.rows ?? []).map((x) => [Number(x.hour_of_day), x]));
    if (![...dias.values(), ...horas.values()].some((x) => num(x.total_sales) > 0)) return c.append(vacio());

    const dos = h('div', 'dash-dos');
    const b1 = h('div');
    const g1 = h('div', 'dash-grafica');
    const vDias = DIAS.map((_, i) => num(dias.get(i)?.total_sales));
    b1.append(subtitulo('Por día de la semana'), g1);
    dos.append(b1);

    const conVentas = [...horas.entries()].filter(([, x]) => num(x.total_sales) > 0).map(([k]) => k);
    const desdeH = Math.min(9, ...conVentas);
    const hastaH = Math.max(21, ...conVentas);
    const listaH = Array.from({ length: hastaH - desdeH + 1 }, (_, i) => desdeH + i);
    const vHoras = listaH.map((k) => num(horas.get(k)?.total_sales));
    const b2 = h('div');
    const g2 = h('div', 'dash-grafica');
    b2.append(subtitulo('Por hora del día'), g2);
    dos.append(b2);
    c.append(dos);

    columnChart(g1, { labels: DIAS_CORTO, fullLabels: DIAS.map((d, i) => `${d} · ${fEnt(num(dias.get(i)?.orders))} pedidos`), values: vDias, color, format: fEur, axisFormat: fEurEje, ariaLabel: 'Ventas por día de la semana' });
    columnChart(g2, { labels: listaH.map((k) => String(k)), fullLabels: listaH.map((k) => `De ${k}:00 a ${k + 1}:00 · ${fEnt(num(horas.get(k)?.orders))} pedidos`), values: vHoras, color, format: fEur, axisFormat: fEurEje, ariaLabel: 'Ventas por hora' });
    b1.append(dataTable(['Día', 'Ventas', 'Pedidos'], DIAS.map((d, i) => [d, fEur(vDias[i]), fEnt(num(dias.get(i)?.orders))])));
    b2.append(dataTable(['Hora', 'Ventas', 'Pedidos'], listaH.map((k, i) => [`${k}:00`, fEur(vHoras[i]), fEnt(num(horas.get(k)?.orders))])));
  }

  function pintarDesglose(c, t) {
    const r = t.desglose?.rows?.[0];
    if (!r) return c.append(vacio());
    const bruto = num(r.gross_sales);
    const desc = num(r.discounts);
    const dev = num(r.returns);
    const neto = num(r.net_sales);
    const total = num(r.total_sales);
    const cifras = h('div', 'dash-cifras');
    cifras.append(
      cifra('Descuentos', fEur(Math.abs(desc))),
      cifra('Devoluciones', fEur(Math.abs(dev))),
    );
    c.append(cifras);
    if (bruto > 0) {
      c.append(h('p', 'ayuda', `Los descuentos son el ${fPct(Math.abs(desc) / bruto)} y las devoluciones el ${fPct(Math.abs(dev) / bruto)} de las ventas brutas.`));
    }
    const lista = h('dl', 'dash-cuentas');
    const fila = (nombre, valor, cls = '') => {
      const dt = h('dt', cls, nombre);
      const dd = h('dd', cls, fEur(valor));
      lista.append(dt, dd);
    };
    fila('Ventas brutas', bruto);
    fila('− Descuentos', -Math.abs(desc));
    fila('− Devoluciones', -Math.abs(dev));
    fila('Ventas netas', neto, 'total');
    fila('+ Impuestos y envíos', total - neto);
    fila('Ventas totales', total, 'total');
    c.append(lista);
  }

  // percent_change viene ya en %; null si no hay periodo anterior.
  function pct(v) {
    return v === null || v === undefined ? null : Number(v);
  }

  // ---------- Eventos
  container.querySelectorAll('[data-grupo]').forEach((grupo) => {
    grupo.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      filtros[grupo.dataset.grupo] = b.dataset.valor;
      verTodosProductos = false;
      pintarFiltros();
      if (filtros.periodo === 'personalizado' && !fechasValidas()) return;
      cargar();
    });
  });

  function fechasValidas() {
    const ok = desde.value && hasta.value && desde.value <= hasta.value;
    msg.replaceChildren(ok ? '' : h('span', 'aviso', 'Elige una fecha de inicio anterior a la de fin.'));
    return ok;
  }
  for (const input of [desde, hasta]) {
    input.addEventListener('change', () => {
      if (!fechasValidas()) return;
      filtros.desde = desde.value;
      filtros.hasta = hasta.value;
      cargar();
    });
  }
  $('[data-recargar]').addEventListener('click', () => cargar({ forzar: true }));

  // Redibujar al girar el móvil o cambiar el ancho.
  let ancho = container.clientWidth;
  let timer = null;
  const onResize = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (Math.abs(container.clientWidth - ancho) < 8) return;
      ancho = container.clientWidth;
      pintar();
    }, 150);
  };
  window.addEventListener('resize', onResize);

  pintarFiltros();
  cargar();

  return () => {
    window.removeEventListener('resize', onResize);
    clearTimeout(timer);
    hideTip();
    peticion++;
  };
}
