// Inventario: qué se está quedando sin stock, qué se ha agotado y se vendía,
// tallas que faltan en un modelo y sugerencia de pedido.
//
// Los datos (stock actual y ventas de los últimos 60 días por variante) llegan
// de la función "dashboard" de Supabase (vista inventario). La última consulta
// se guarda en el móvil para verla sin conexión.
import { hasSession, isConfigured, callFunction } from '../../app/js/supabase.js';
import { load, save } from '../../app/js/storage.js';
import { loadStyles, copyWithFeedback } from '../../app/js/ui.js';
import { AJUSTES_POR_DEFECTO, variantes, analizar, aPedir, textoPedido, costePedido } from './calculo.js';

const CACHE_KEY = 'inventario-datos';
const AJUSTES_KEY = 'inventario-ajustes';
const POR_PAGINA = 30;

const OPCIONES = {
  dias: [7, 14, 21, 30],
  minimo: [0, 1, 2, 3],
  semanas: [2, 4, 8],
};

const entero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
const fEnt = (v) => entero.format(v);
const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });

function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export async function mount(container) {
  loadStyles('tools/dashboards/dashboards.css');
  loadStyles('tools/inventario/inventario.css');

  if (!isConfigured() || !hasSession()) {
    container.innerHTML = `
      <div class="tarjeta">
        <p>Para ver el inventario este móvil tiene que estar conectado con la cuenta de la tienda.</p>
        <a class="btn btn-primario" href="#/">Ir al inicio para conectar</a>
      </div>`;
    return;
  }

  const guardados = load(AJUSTES_KEY, {});
  const ajustes = { ...AJUSTES_POR_DEFECTO };
  for (const k of Object.keys(OPCIONES)) if (OPCIONES[k].includes(guardados[k])) ajustes[k] = guardados[k];
  const filtro = { marca: '', tipo: '', vista: 'acabando' };

  const chips = (grupo, valores, texto) => valores
    .map((v) => `<button type="button" class="chip" data-valor="${v}" aria-pressed="false">${texto(v)}</button>`).join('');

  container.innerHTML = `
    <div class="inventario">
      <div class="tarjeta inv-filtros">
        <div class="fila">
          <div class="campo"><label for="invMarca">Marca</label><select id="invMarca"><option value="">Todas</option></select></div>
          <div class="campo"><label for="invTipo">Tipo</label><select id="invTipo"><option value="">Todos</option></select></div>
        </div>
        <details class="inv-ajustes">
          <summary>Ajustes del aviso y del pedido</summary>
          <div class="campo">
            <span class="etiqueta-campo" id="lblDias">Avisar cuando queden menos de</span>
            <div class="chips dash-chips" role="group" aria-labelledby="lblDias" data-ajuste="dias">${chips('dias', OPCIONES.dias, (v) => `${v} días`)}</div>
          </div>
          <div class="campo">
            <span class="etiqueta-campo" id="lblMinimo">…o cuando queden como mucho</span>
            <div class="chips dash-chips" role="group" aria-labelledby="lblMinimo" data-ajuste="minimo">${chips('minimo', OPCIONES.minimo, (v) => (v === 0 ? 'No usar' : `${v} ud.`))}</div>
          </div>
          <div class="campo">
            <span class="etiqueta-campo" id="lblSemanas">Pedir para cubrir</span>
            <div class="chips dash-chips" role="group" aria-labelledby="lblSemanas" data-ajuste="semanas">${chips('semanas', OPCIONES.semanas, (v) => `${v} semanas`)}</div>
          </div>
          <p class="ayuda">Se calcula con lo vendido en los últimos 60 días. Solo avisa de lo que se ha vendido en ese tiempo.</p>
        </details>
        <div class="dash-estado">
          <span class="ayuda" data-estado></span>
          <button type="button" class="btn btn-secundario dash-recargar" data-recargar>Actualizar</button>
        </div>
        <div class="mensajes" data-msg role="alert"></div>
      </div>

      <div class="inv-cuerpo" data-cuerpo>
        <div class="dash-cifras" data-cifras></div>
        <div class="chips dash-chips inv-pestanas" role="group" aria-label="Qué ver" data-vistas></div>
        <section class="tarjeta inv-lista" data-lista></section>
      </div>
    </div>`;

  const $ = (s) => container.querySelector(s);
  const selMarca = $('#invMarca');
  const selTipo = $('#invTipo');
  const estado = $('[data-estado]');
  const msg = $('[data-msg]');
  const cuerpo = $('[data-cuerpo]');

  let datos = load(CACHE_KEY, null);
  let lista = [];
  let pagina = 1;
  let peticion = 0;

  function pintarAjustes() {
    container.querySelectorAll('[data-ajuste]').forEach((g) => {
      g.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.valor) === ajustes[g.dataset.ajuste])));
    });
  }

  function rellenarSelect(sel, valores, actual) {
    const primero = sel.options[0];
    sel.replaceChildren(primero);
    for (const v of valores) {
      const o = h('option', '', v);
      o.value = v;
      sel.append(o);
    }
    sel.value = valores.includes(actual) ? actual : '';
  }

  function prepararDatos() {
    lista = variantes(datos.filas, datos.dias);
    const unicos = (k) => [...new Set(lista.map((v) => v[k]))].sort((a, b) => a.localeCompare(b, 'es'));
    rellenarSelect(selMarca, unicos('marca'), filtro.marca);
    rellenarSelect(selTipo, unicos('tipo'), filtro.tipo);
    filtro.marca = selMarca.value;
    filtro.tipo = selTipo.value;
  }

  function pintarEstado(desdeCache) {
    if (!datos) return;
    const f = new Date(datos.generado);
    const cuando = f.toDateString() === new Date().toDateString()
      ? `hoy a las ${f.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
      : f.toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    estado.textContent = `${desdeCache ? 'Últimos datos guardados' : 'Datos de Shopify'}: ${cuando}`;
  }

  async function cargar() {
    const mia = ++peticion;
    msg.replaceChildren();
    cuerpo.classList.add('cargando');
    estado.textContent = 'Cargando el stock de Shopify…';
    try {
      const d = await callFunction('dashboard', { vista: 'inventario' }, 45000);
      if (mia !== peticion) return;
      datos = d;
      save(CACHE_KEY, d);
      prepararDatos();
      pintarEstado(false);
      pintar();
    } catch (err) {
      if (mia !== peticion) return;
      const texto = err.status === 401
        ? 'La sesión de este móvil ha caducado: vuelve al inicio y conéctalo otra vez.'
        : err.name === 'TimeoutError' || err.name === 'AbortError'
          ? 'Shopify está tardando demasiado. Prueba otra vez en un momento.'
          : err instanceof TypeError
            ? 'Sin conexión a internet.'
            : `No se ha podido cargar el stock: ${err.message}`;
      msg.replaceChildren(h('span', 'error', datos ? `${texto} Se muestran los últimos datos guardados.` : texto));
      pintarEstado(true);
      if (!datos) $('[data-lista]').replaceChildren(h('p', 'dash-vacio', '—'));
    } finally {
      if (mia === peticion) cuerpo.classList.remove('cargando');
    }
  }

  function filtradas() {
    return lista.filter((v) => (!filtro.marca || v.marca === filtro.marca) && (!filtro.tipo || v.tipo === filtro.tipo));
  }

  function cifra(titulo, valor, nota) {
    const t = h('div', 'dash-cifra');
    t.append(h('span', 'dash-cifra-titulo', titulo), h('strong', 'dash-cifra-valor', valor));
    if (nota) t.append(h('span', 'dash-delta neutro', nota));
    return t;
  }

  function pintar() {
    if (!datos) return;
    const r = analizar(filtradas(), ajustes);
    const paraPedir = [...r.acabando, ...r.agotados];
    const unidades = paraPedir.reduce((s, v) => s + aPedir(v, ajustes.semanas), 0);

    $('[data-cifras]').replaceChildren(
      cifra('Se están acabando', fEnt(r.acabando.length), 'variantes'),
      cifra('Agotadas que se vendían', fEnt(r.agotados.length), 'variantes'),
      cifra('Unidades a pedir', fEnt(unidades), `para ${ajustes.semanas} semanas`),
    );
    const cp = costePedido(paraPedir, ajustes.semanas);
    if (cp.conCoste > 0) {
      $('[data-cifras]').append(cifra('Coste del pedido', eur.format(cp.total), cp.conCoste < cp.variantes ? `solo ${fEnt(cp.conCoste)} de ${fEnt(cp.variantes)} variantes tienen coste` : 'a coste por artículo'));
    }

    const vistas = [
      ['acabando', 'Se está acabando', r.acabando.length],
      ['agotados', 'Agotado y se vendía', r.agotados.length],
      ['rotas', 'Tallas que faltan', r.rotas.length],
      ...(r.negativos.length ? [['negativos', 'Stock negativo', r.negativos.length]] : []),
    ];
    if (!vistas.some(([id]) => id === filtro.vista)) filtro.vista = 'acabando';
    const pest = $('[data-vistas]');
    pest.replaceChildren();
    for (const [id, txt, n] of vistas) {
      const b = h('button', 'chip', `${txt} (${fEnt(n)})`);
      b.type = 'button';
      b.dataset.valor = id;
      b.setAttribute('aria-pressed', String(id === filtro.vista));
      pest.append(b);
    }

    const sec = $('[data-lista]');
    sec.replaceChildren();
    if (filtro.vista === 'rotas') return pintarRotas(sec, r.rotas);

    const items = r[filtro.vista];
    const explicacion = {
      acabando: `Quedan menos de ${ajustes.dias} días de venta${ajustes.minimo ? ` o ${ajustes.minimo} ud. o menos` : ''}. Lo más urgente, primero.`,
      agotados: 'Variantes a 0 que se han vendido en los últimos 60 días: son ventas que se pueden estar perdiendo.',
      negativos: 'Shopify cuenta menos de 0 unidades: seguramente se vendió algo que no estaba dado de alta. Conviene revisar el recuento.',
    }[filtro.vista];
    const cab = h('div', 'inv-cabecera');
    cab.append(h('p', 'ayuda', explicacion));
    if (filtro.vista !== 'negativos' && paraPedir.length) {
      const copiar = h('button', 'btn btn-primario', 'Copiar pedido');
      copiar.type = 'button';
      copiar.title = 'Copia lo que se está acabando y lo agotado, por marca';
      copiar.addEventListener('click', () => copyWithFeedback(copiar, textoPedido(paraPedir, ajustes.semanas)));
      cab.append(copiar);
    }
    sec.append(cab);
    if (!items.length) {
      sec.append(h('p', 'dash-vacio', filtro.vista === 'acabando' ? 'Nada se está acabando con estos filtros.' : 'No hay nada en esta lista.'));
      return;
    }

    const ul = h('ul', 'inv-items');
    for (const v of items.slice(0, pagina * POR_PAGINA)) ul.append(itemVariante(v));
    sec.append(ul);
    if (items.length > pagina * POR_PAGINA) {
      const mas = h('button', 'btn btn-secundario dash-mas', `Ver más (${fEnt(items.length - pagina * POR_PAGINA)})`);
      mas.type = 'button';
      mas.addEventListener('click', () => { pagina++; pintar(); });
      sec.append(mas);
    }
  }

  function itemVariante(v) {
    const li = h('li', 'inv-item');
    const cab = h('div', 'inv-item-cab');
    const nombre = h('div', 'inv-item-nombre');
    nombre.append(h('strong', '', v.producto), h('span', 'inv-item-variante', [v.variante, v.marca].filter(Boolean).join(' · ')));
    cab.append(nombre);
    if (filtro.vista !== 'negativos') cab.append(h('span', 'inv-pedir', `Pedir ${fEnt(aPedir(v, ajustes.semanas))}`));
    li.append(cab);
    if (v.sku) li.append(h('span', 'inv-sku', v.sku));
    const datosTxt = [
      v.stock < 0 ? `Stock ${fEnt(v.stock)}` : v.stock === 0 ? 'Agotado' : `Quedan ${fEnt(v.stock)}`,
      `${fEnt(v.vendidas)} vendidas en 60 días`,
    ];
    if (v.stock > 0 && v.diasQuedan !== null) datosTxt.push(v.diasQuedan < 1 ? 'se acaba ya' : `se acaba en unos ${fEnt(Math.round(v.diasQuedan))} días`);
    li.append(h('span', 'inv-item-datos', datosTxt.join(' · ')));
    return li;
  }

  function pintarRotas(sec, rotas) {
    sec.append(h('p', 'ayuda', 'Modelos con una talla a 0 entre tallas que sí tienen stock. Primero, los que faltan y se venden.'));
    if (!rotas.length) {
      sec.append(h('p', 'dash-vacio', 'No falta ninguna talla intermedia con estos filtros.'));
      return;
    }
    const ul = h('ul', 'inv-items');
    for (const g of rotas.slice(0, pagina * POR_PAGINA)) {
      const li = h('li', 'inv-item');
      const nombre = h('div', 'inv-item-nombre');
      nombre.append(h('strong', '', g.producto), h('span', 'inv-item-variante', [g.color, g.marca].filter(Boolean).join(' · ')));
      li.append(nombre);
      const tallas = h('div', 'inv-tallas');
      const faltan = new Set(g.faltan.map((v) => v.talla));
      for (const t of g.tallas) {
        const c = h('span', `inv-talla${t.stock > 0 ? '' : faltan.has(t.talla) ? ' falta' : ' cero'}`);
        c.append(h('span', '', t.talla), h('small', '', t.stock > 0 ? fEnt(t.stock) : '0'));
        c.title = `Talla ${t.talla}: ${t.stock > 0 ? `${t.stock} en stock` : 'sin stock'}`;
        tallas.append(c);
      }
      li.append(tallas);
      const vendidasFaltan = g.faltan.reduce((s, v) => s + v.vendidas, 0);
      li.append(h('span', 'inv-item-datos', `Faltan: ${g.faltan.map((v) => v.talla).join(', ')}${vendidasFaltan ? ` · se vendieron ${fEnt(vendidasFaltan)} en 60 días` : ''}`));
      ul.append(li);
    }
    sec.append(ul);
    if (rotas.length > pagina * POR_PAGINA) {
      const mas = h('button', 'btn btn-secundario dash-mas', `Ver más (${fEnt(rotas.length - pagina * POR_PAGINA)})`);
      mas.type = 'button';
      mas.addEventListener('click', () => { pagina++; pintar(); });
      sec.append(mas);
    }
  }

  // ---------- Eventos
  container.querySelectorAll('[data-ajuste]').forEach((g) => {
    g.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      ajustes[g.dataset.ajuste] = Number(b.dataset.valor);
      save(AJUSTES_KEY, ajustes);
      pintarAjustes();
      pagina = 1;
      pintar();
    });
  });
  $('[data-vistas]').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    filtro.vista = b.dataset.valor;
    pagina = 1;
    pintar();
  });
  for (const [sel, k] of [[selMarca, 'marca'], [selTipo, 'tipo']]) {
    sel.addEventListener('change', () => { filtro[k] = sel.value; pagina = 1; pintar(); });
  }
  $('[data-recargar]').addEventListener('click', cargar);

  pintarAjustes();
  if (datos?.filas) {
    prepararDatos();
    pintarEstado(true);
    pintar();
  }
  cargar();

  return () => { peticion++; };
}
