// Diccionarios de tipos y marcas para el SKU. Se juntan tres fuentes:
//  1. data/tipos.json y data/marcas.json (los del repo),
//  2. la lista compartida en Supabase (copia guardada en el móvil para usarla
//     sin conexión),
//  3. lo añadido en este móvil que aún no se ha podido compartir (sin conexión
//     o móvil sin conectar). Se sube solo en cuanto se pueda.
import { load, save } from '../../app/js/storage.js';
import { esc } from '../../app/js/ui.js';
import { isConfigured, hasSession, rest } from '../../app/js/supabase.js';
import { normalize, parse } from './sku.js';

// Valor del desplegable para "Otro tipo" / "Otra marca".
export const OTRO = '__otro__';

const COMPARTIDO = 'diccionario-compartido';
const PENDIENTE = 'diccionario-extra';
const empty = () => ({ tipos: {}, marcas: {} });

function connected() {
  return isConfigured() && hasSession();
}

// Sube lo pendiente y descarga la lista compartida. Sin conexión no hace nada.
async function sync() {
  if (!connected()) return;
  try {
    const pendiente = load(PENDIENTE, empty());
    for (const lista of ['tipos', 'marcas']) {
      for (const [codigo, nombre] of Object.entries(pendiente[lista] ?? {})) {
        try {
          await rest('diccionario', { method: 'POST', body: { lista, codigo, nombre } });
        } catch (err) {
          // 409: ese código ya está en la lista compartida, que es la que manda.
          if (err.status !== 409) throw err;
        }
        delete pendiente[lista][codigo];
        save(PENDIENTE, pendiente);
      }
    }
    const rows = await rest('diccionario?select=lista,codigo,nombre');
    const compartido = empty();
    for (const r of rows ?? []) if (compartido[r.lista]) compartido[r.lista][r.codigo] = r.nombre;
    save(COMPARTIDO, compartido);
  } catch (err) {
    console.warn('No se ha podido sincronizar la lista de tipos y marcas:', err.message);
  }
}

export async function loadDicts() {
  const get = async (name) => {
    try {
      const r = await fetch(`data/${name}.json`);
      return r.ok ? await r.json() : {};
    } catch {
      return {};
    }
  };
  const [[tipos, marcas]] = await Promise.all([Promise.all([get('tipos'), get('marcas')]), sync()]);
  const compartido = load(COMPARTIDO, empty());
  const pendiente = load(PENDIENTE, empty());
  return {
    tipos: { ...tipos, ...compartido.tipos, ...pendiente.tipos },
    marcas: { ...marcas, ...compartido.marcas, ...pendiente.marcas },
  };
}

export function options(dict, selected) {
  return Object.entries(dict)
    .sort((a, b) => a[1].localeCompare(b[1], 'es'))
    .map(([code, name]) => `<option value="${esc(code)}"${code === selected ? ' selected' : ''}>${esc(name)} (${esc(code)})</option>`)
    .join('');
}

// Rellena los desplegables de tipo y marca con "Elige…" y "Otro…".
export function fillSelects(tipoSelect, marcaSelect, dicts, gen) {
  if (gen.tipo && gen.tipo !== OTRO && !(gen.tipo in dicts.tipos)) gen.tipo = '';
  if (gen.marca && gen.marca !== OTRO && !(gen.marca in dicts.marcas)) gen.marca = '';
  tipoSelect.innerHTML = `<option value="">Elige…</option>${options(dicts.tipos, gen.tipo)}<option value="${OTRO}"${gen.tipo === OTRO ? ' selected' : ''}>Otro…</option>`;
  marcaSelect.innerHTML = `<option value="">Elige…</option>${options(dicts.marcas, gen.marca)}<option value="${OTRO}"${gen.marca === OTRO ? ' selected' : ''}>Otra…</option>`;
}

// Código de 3 letras a partir del nombre (Body -> BOD).
export function codeFromName(name) {
  return normalize(name).slice(0, 3);
}

const TEXTOS = {
  tipos: { falta: 'Escribe el nombre del tipo nuevo.', cosa: 'tipo' },
  marcas: { falta: 'Escribe el nombre de la marca nueva.', cosa: 'marca' },
};

// Qué impide añadir este código a la lista (o null si se puede).
export function newCodeProblem(dicts, lista, codigo, nombre) {
  const n = String(nombre ?? '').trim();
  if (!n) return TEXTOS[lista].falta;
  if (!/^[A-Z0-9]{3}$/.test(codigo)) return 'El código debe tener 3 letras o números.';
  const existente = dicts[lista][codigo];
  if (existente !== undefined && normalize(existente) !== normalize(n)) {
    return `El código ${codigo} ya es ${existente}. Cambia el código.`;
  }
  const mismoNombre = Object.entries(dicts[lista]).find(([c, nom]) => c !== codigo && normalize(nom) === normalize(n));
  if (mismoNombre) return `${mismoNombre[1]} ya está en la lista con el código ${mismoNombre[0]}. Elígelo en el desplegable.`;
  return null;
}

// Añade un tipo o una marca a la lista. Se guarda al momento en este móvil
// (antes del primer await, así el desplegable ya lo tiene) y, si el móvil está
// conectado, se comparte con todos; si no, se compartirá en cuanto se pueda.
// Devuelve { ok, codigo, compartido, yaEstaba, error }.
export async function addCode(dicts, lista, codigoRaw, nombreRaw) {
  const codigo = normalize(codigoRaw);
  const nombre = String(nombreRaw ?? '').trim();
  const problema = newCodeProblem(dicts, lista, codigo, nombre);
  if (problema) return { ok: false, error: problema };
  if (dicts[lista][codigo] !== undefined) return { ok: true, codigo, yaEstaba: true, nombre: dicts[lista][codigo] };

  dicts[lista][codigo] = nombre;
  const pendiente = load(PENDIENTE, empty());
  pendiente[lista][codigo] = nombre;
  save(PENDIENTE, pendiente);
  if (!connected()) return { ok: true, codigo, compartido: false };

  const quitarPendiente = () => {
    const p = load(PENDIENTE, empty());
    delete p[lista][codigo];
    save(PENDIENTE, p);
  };
  try {
    await rest('diccionario', { method: 'POST', body: { lista, codigo, nombre } });
    quitarPendiente();
    const c = load(COMPARTIDO, empty());
    c[lista][codigo] = nombre;
    save(COMPARTIDO, c);
    return { ok: true, codigo, compartido: true };
  } catch (err) {
    if (err.status === 409) {
      quitarPendiente();
      delete dicts[lista][codigo];
      return { ok: false, error: `Alguien acaba de usar el código ${codigo} para otro ${TEXTOS[lista].cosa}. Cambia el código.` };
    }
    // Sin conexión u otro fallo: se queda pendiente en este móvil.
    return { ok: true, codigo, compartido: false };
  }
}

function addedMessage(nombre, r) {
  if (r.yaEstaba) return `${nombre} ya estaba en la lista.`;
  if (r.compartido) return `${nombre} añadido a la lista. Ya aparece en todos los móviles.`;
  if (connected()) return `${nombre} guardado en este móvil. Se compartirá con los demás cuando haya conexión.`;
  return `${nombre} guardado en este móvil.`;
}

// ---------- Bloques "Otro tipo" / "Otra marca" (mismo HTML en las dos herramientas)

export function newCodeHtml() {
  const bloque = (key, lista, etiqueta, ph, phCod) => `
    <div class="nuevo-codigo" data-nuevo="${key}" hidden>
      <div class="fila">
        <div class="campo"><label for="nuevo-${key}-nombre">${etiqueta}</label><input id="nuevo-${key}-nombre" autocomplete="off" placeholder="${ph}"></div>
        <div class="campo"><label for="nuevo-${key}-codigo">Código (3 letras)</label><input id="nuevo-${key}-codigo" class="mono" maxlength="3" autocomplete="off" placeholder="${phCod}"></div>
      </div>
      <button type="button" class="btn btn-secundario btn-pequeno" data-anadir="${lista}">Añadir a la lista</button>
    </div>`;
  return `${bloque('tipo', 'tipos', 'Nombre del tipo nuevo', 'Body', 'BOD')}
    ${bloque('marca', 'marcas', 'Nombre de la marca nueva', 'Marca', 'MAR')}
    <div class="mensajes" data-msg-lista></div>`;
}

// Conecta los bloques de newCodeHtml(). state necesita gen, nuevoTipo y
// nuevaMarca; refresh() vuelve a pintar los desplegables y el formulario.
export function setupNewCode({ container, state, dicts, refresh }) {
  const $ = (sel) => container.querySelector(sel);
  const partes = {
    tipo: { lista: 'tipos', nuevo: state.nuevoTipo },
    marca: { lista: 'marcas', nuevo: state.nuevaMarca },
  };
  const setMsg = (list) => {
    $('[data-msg-lista]').innerHTML = list.map(([t, m]) => `<span class="${t}">${esc(m)}</span>`).join('');
  };

  for (const [key, { nuevo }] of Object.entries(partes)) {
    const nombre = $(`#nuevo-${key}-nombre`);
    const codigo = $(`#nuevo-${key}-codigo`);
    nombre.addEventListener('input', () => {
      nuevo.nombre = nombre.value;
      if (!codigo.dataset.tocado) {
        nuevo.codigo = codeFromName(nombre.value);
        codigo.value = nuevo.codigo;
      }
      setMsg([]);
      refresh();
    });
    codigo.addEventListener('input', () => {
      nuevo.codigo = codeFromName(codigo.value);
      codigo.dataset.tocado = codigo.value ? '1' : '';
      setMsg([]);
      refresh();
    });
  }

  function reset(key) {
    const { nuevo } = partes[key];
    nuevo.nombre = '';
    nuevo.codigo = '';
    $(`#nuevo-${key}-nombre`).value = '';
    $(`#nuevo-${key}-codigo`).value = '';
    $(`#nuevo-${key}-codigo`).dataset.tocado = '';
  }

  container.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-anadir]');
    if (!btn) return;
    const key = btn.dataset.anadir === 'tipos' ? 'tipo' : 'marca';
    const { lista, nuevo } = partes[key];
    btn.disabled = true;
    const texto = btn.textContent;
    btn.textContent = 'Añadiendo…';
    const nombre = nuevo.nombre.trim();
    const r = await addCode(dicts, lista, nuevo.codigo, nombre);
    btn.disabled = false;
    btn.textContent = texto;
    if (!r.ok) {
      setMsg([['error', r.error]]);
      return;
    }
    state.gen[key] = r.codigo;
    reset(key);
    setMsg([['ok', addedMessage(r.nombre ?? nombre, r)]]);
    refresh();
  });

  // Al generar o copiar con "Otro…" elegido, se añade a la lista sin pulsar el
  // botón. No se espera a la red: el menú de compartir tiene que abrirse ya.
  return function commitPending() {
    for (const key of ['tipo', 'marca']) {
      const { lista, nuevo } = partes[key];
      if (state.gen[key] !== OTRO) continue;
      const nombre = nuevo.nombre.trim();
      const codigo = normalize(nuevo.codigo);
      if (newCodeProblem(dicts, lista, codigo, nombre)) continue;
      state.gen[key] = codigo;
      reset(key);
      // addCode ya ha guardado el código al volver de esta llamada; la subida sigue sola.
      addCode(dicts, lista, codigo, nombre)
        .then((r) => setMsg(r.ok ? [['ok', addedMessage(nombre, r)]] : [['error', r.error]]));
    }
    refresh();
  };
}

// Lista <dl> con cada parte del SKU explicada.
export function skuExplained(sku, dicts) {
  const p = parse(sku, dicts);
  return p ? `
    <div><dt>Tipo</dt><dd>${esc(p.tipo.nombre ?? p.tipo.codigo)}</dd></div>
    <div><dt>Marca</dt><dd>${esc(p.marca.nombre ?? p.marca.codigo)}</dd></div>
    <div><dt>Modelo</dt><dd>${esc(p.modelo)}</dd></div>
    <div><dt>Talla</dt><dd>${esc(p.talla)}</dd></div>
    <div><dt>Color</dt><dd>${esc(p.color)}</dd></div>` : '';
}
