// Diccionarios de tipos y marcas para el SKU: los del repo (data/*.json) más
// los añadidos desde la app en este dispositivo.
import { load, save } from '../../app/js/storage.js';
import { esc } from '../../app/js/ui.js';
import { normalize, parse } from './sku.js';

// Valor del desplegable para "Otro tipo" / "Otra marca".
export const OTRO = '__otro__';

export async function loadDicts() {
  const get = async (name) => {
    try {
      const r = await fetch(`data/${name}.json`);
      return r.ok ? await r.json() : {};
    } catch {
      return {};
    }
  };
  const [tipos, marcas] = await Promise.all([get('tipos'), get('marcas')]);
  const extra = load('diccionario-extra', { tipos: {}, marcas: {} });
  return { tipos: { ...tipos, ...extra.tipos }, marcas: { ...marcas, ...extra.marcas } };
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

// Guarda en este dispositivo un tipo o una marca nuevos, para la próxima vez.
// kind: 'tipos' | 'marcas'. Devuelve true si se ha guardado.
export function rememberCode(dicts, kind, codigo, nombre) {
  if (String(codigo).length !== 3) return false;
  const extra = load('diccionario-extra', { tipos: {}, marcas: {} });
  extra[kind][codigo] = String(nombre ?? '').trim() || codigo;
  dicts[kind][codigo] = extra[kind][codigo];
  save('diccionario-extra', extra);
  return true;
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
