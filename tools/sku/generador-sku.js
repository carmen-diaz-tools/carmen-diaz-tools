// Generador de SKU: crea un SKU a partir de tipo, marca, modelo, talla y color,
// o explica uno que ya existe. Es la misma lógica que usa el generador de
// etiquetas, pero por separado, para dar de alta productos en Shopify.
import { generate, validate } from './sku.js';
import { OTRO, loadDicts, fillSelects, codeFromName, rememberCode, skuExplained } from './diccionarios.js';
import { load, save } from '../../app/js/storage.js';
import { messages, loadStyles, copyWithFeedback } from '../../app/js/ui.js';

// Clave con la que se pasa un SKU al generador de etiquetas.
export const HANDOFF_KEY = 'sku-para-etiqueta';

export async function mount(container) {
  loadStyles('tools/sku/sku.css');
  const dicts = await loadDicts();
  const recuerdo = load('ultimo', {});

  const state = {
    modo: 'crear', // 'crear' | 'leer'
    gen: { tipo: recuerdo.tipo ?? '', marca: recuerdo.marca ?? '', modelo: '', talla: '', color: '' },
    nuevoTipo: { codigo: '', nombre: '' },
    nuevaMarca: { codigo: '', nombre: '' },
    skuLeer: '',
  };

  container.innerHTML = `
    <div class="generador-sku">
      <section class="tarjeta">
        <div class="chips" data-grupo="modo">
          <button type="button" class="chip" data-valor="crear" aria-pressed="true">Crear SKU</button>
          <button type="button" class="chip" data-valor="leer" aria-pressed="false">Leer un SKU</button>
        </div>

        <div data-bloque="crear">
          <div class="fila">
            <div class="campo"><label for="genTipo">Tipo</label><select id="genTipo"></select></div>
            <div class="campo"><label for="genMarca">Marca</label><select id="genMarca"></select></div>
          </div>
          <div class="fila" data-nuevo="tipo" hidden>
            <div class="campo"><label for="nuevoTipoNombre">Nombre del tipo nuevo</label><input id="nuevoTipoNombre" placeholder="Body"></div>
            <div class="campo"><label for="nuevoTipoCodigo">Código (3 letras)</label><input id="nuevoTipoCodigo" class="mono" maxlength="3" placeholder="BOD"></div>
          </div>
          <div class="fila" data-nuevo="marca" hidden>
            <div class="campo"><label for="nuevaMarcaNombre">Nombre de la marca nueva</label><input id="nuevaMarcaNombre" placeholder="Marca"></div>
            <div class="campo"><label for="nuevaMarcaCodigo">Código (3 letras)</label><input id="nuevaMarcaCodigo" class="mono" maxlength="3" placeholder="MAR"></div>
          </div>
          <div class="campo"><label for="genModelo">Modelo</label><input id="genModelo" autocomplete="off" placeholder="Maite"></div>
          <div class="fila">
            <div class="campo">
              <label for="genTalla">Talla</label>
              <input id="genTalla" autocomplete="off" autocapitalize="characters" placeholder="95B">
              <span class="ayuda">XXL se guarda como 2XL, XXXL como 3XL…</span>
            </div>
            <div class="campo"><label for="genColor">Color</label><input id="genColor" autocomplete="off" placeholder="Tierra"></div>
          </div>
        </div>

        <div data-bloque="leer" hidden>
          <div class="campo">
            <label for="skuLeer">SKU</label>
            <input id="skuLeer" class="mono" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="SUJ-SEL-0MAITE-95B-TIERRA">
            <span class="ayuda">Escribe un SKU y verás qué significa cada parte.</span>
          </div>
        </div>

        <div class="mensajes" data-msg></div>
      </section>

      <section class="tarjeta sku-resultado" data-sku hidden>
        <span class="etiqueta-campo">SKU</span>
        <div class="sku-linea">
          <code data-sku-texto></code>
          <button type="button" class="btn btn-secundario btn-pequeno" data-copiar>Copiar</button>
        </div>
        <dl class="sku-claro" data-sku-claro></dl>
        <p class="nota">Pon este SKU en los campos <strong>SKU</strong> y <strong>Código de barras</strong> del producto en Shopify. Así el lector del POS lo encuentra.</p>
        <button type="button" class="btn btn-primario btn-bloque" data-etiqueta>Hacer etiqueta con este SKU</button>
      </section>
    </div>`;

  const $ = (sel) => container.querySelector(sel);
  fillSelects($('#genTipo'), $('#genMarca'), dicts, state.gen);

  let skuActual = '';

  function calcular() {
    const msgs = [];
    if (state.modo === 'leer') {
      const s = state.skuLeer.trim().toUpperCase();
      if (!s) return { sku: '', msgs: [['ok', 'Escribe el SKU.']] };
      const v = validate(s, dicts);
      v.errores.forEach((e) => msgs.push(['error', e]));
      v.avisos.forEach((a) => msgs.push(['aviso', a]));
      return { sku: v.errores.length ? '' : s, msgs };
    }
    const tipo = state.gen.tipo === OTRO ? state.nuevoTipo.codigo : state.gen.tipo;
    const marca = state.gen.marca === OTRO ? state.nuevaMarca.codigo : state.gen.marca;
    const r = generate({ ...state.gen, tipo, marca }, dicts);
    // Un tipo o marca nuevo aún no está en el diccionario: no hace falta avisar.
    const avisos = state.gen.tipo === OTRO || state.gen.marca === OTRO ? [] : r.avisos;
    if (r.errores.length) msgs.push(['ok', `${r.errores.join(' · ')}.`]);
    avisos.forEach((a) => msgs.push(['aviso', a]));
    return { sku: r.sku, msgs };
  }

  function update() {
    $('[data-bloque="crear"]').hidden = state.modo !== 'crear';
    $('[data-bloque="leer"]').hidden = state.modo !== 'leer';
    $('[data-nuevo="tipo"]').hidden = state.gen.tipo !== OTRO;
    $('[data-nuevo="marca"]').hidden = state.gen.marca !== OTRO;
    container.querySelectorAll('[data-grupo="modo"] .chip')
      .forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.valor === state.modo)));

    const { sku, msgs } = calcular();
    skuActual = sku;
    $('[data-msg]').innerHTML = messages(msgs);
    $('[data-sku]').hidden = !sku;
    $('[data-sku-texto]').textContent = sku;
    $('[data-sku-claro]').innerHTML = sku ? skuExplained(sku, dicts) : '';
  }

  // Guarda los tipos o marcas nuevos y el último tipo y marca usados.
  function recordar() {
    if (state.modo !== 'crear') return;
    let cambia = false;
    if (state.gen.tipo === OTRO && rememberCode(dicts, 'tipos', state.nuevoTipo.codigo, state.nuevoTipo.nombre)) {
      state.gen.tipo = state.nuevoTipo.codigo;
      cambia = true;
    }
    if (state.gen.marca === OTRO && rememberCode(dicts, 'marcas', state.nuevaMarca.codigo, state.nuevaMarca.nombre)) {
      state.gen.marca = state.nuevaMarca.codigo;
      cambia = true;
    }
    if (cambia) {
      fillSelects($('#genTipo'), $('#genMarca'), dicts, state.gen);
      update();
    }
    save('ultimo', { tipo: state.gen.tipo, marca: state.gen.marca });
  }

  container.addEventListener('click', async (ev) => {
    const chip = ev.target.closest('[data-grupo="modo"] .chip');
    if (chip) {
      state.modo = chip.dataset.valor;
      update();
      return;
    }
    if (ev.target.closest('[data-copiar]') && skuActual) {
      recordar();
      await copyWithFeedback(ev.target.closest('[data-copiar]'), skuActual);
      return;
    }
    if (ev.target.closest('[data-etiqueta]') && skuActual) {
      recordar();
      // El generador de etiquetas lo recoge al abrirse.
      save(HANDOFF_KEY, state.modo === 'crear'
        ? { origen: 'generar', gen: { ...state.gen } }
        : { origen: 'manual', sku: skuActual });
      location.hash = '#/etiquetas';
    }
  });

  const bind = (id, apply) => $(id).addEventListener('input', (e) => { apply(e.target.value); update(); });
  bind('#skuLeer', (v) => { state.skuLeer = v; });
  bind('#genModelo', (v) => { state.gen.modelo = v; });
  bind('#genTalla', (v) => { state.gen.talla = v; });
  bind('#genColor', (v) => { state.gen.color = v; });
  bind('#nuevoTipoNombre', (v) => {
    state.nuevoTipo.nombre = v;
    if (!$('#nuevoTipoCodigo').dataset.tocado) {
      state.nuevoTipo.codigo = codeFromName(v);
      $('#nuevoTipoCodigo').value = state.nuevoTipo.codigo;
    }
  });
  bind('#nuevoTipoCodigo', (v) => { state.nuevoTipo.codigo = codeFromName(v); $('#nuevoTipoCodigo').dataset.tocado = '1'; });
  bind('#nuevaMarcaNombre', (v) => {
    state.nuevaMarca.nombre = v;
    if (!$('#nuevaMarcaCodigo').dataset.tocado) {
      state.nuevaMarca.codigo = codeFromName(v);
      $('#nuevaMarcaCodigo').value = state.nuevaMarca.codigo;
    }
  });
  bind('#nuevaMarcaCodigo', (v) => { state.nuevaMarca.codigo = codeFromName(v); $('#nuevaMarcaCodigo').dataset.tocado = '1'; });
  $('#genTipo').addEventListener('change', (e) => { state.gen.tipo = e.target.value; update(); });
  $('#genMarca').addEventListener('change', (e) => { state.gen.marca = e.target.value; update(); });

  update();
}
