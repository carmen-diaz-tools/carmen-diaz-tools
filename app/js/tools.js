// Registro de herramientas. Para añadir una nueva:
//   1. Crea tools/<id>/<id>.js con `export function mount(container) { ... }`
//      (puede devolver una función de limpieza).
//   2. Añade aquí una entrada.
//   3. Añade sus archivos a la lista de sw.js para que funcione sin conexión.

const ICONO_ETIQUETA = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 12.6V4a1 1 0 0 1 1-1h8.6a1 1 0 0 1 .7.3l7.4 7.4a1 1 0 0 1 0 1.4l-8.6 8.6a1 1 0 0 1-1.4 0L3.3 13.3a1 1 0 0 1-.3-.7z"/>
    <circle cx="7.5" cy="7.5" r="1.5"/>
    <path d="M10 13l1-1M12 15l2.5-2.5M14 17l1-1"/>
  </svg>`;

const ICONO_SKU = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 5v14M7 5v14M10 5v9M13 5v9M16 5v14M20 5v9"/>
    <path d="M9.5 18h11"/>
  </svg>`;

const ICONO_DASHBOARDS = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 3v18h18"/>
    <path d="M7 15l4-4 3 3 5-6"/>
  </svg>`;

const ICONO_INVENTARIO = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 7l9-4 9 4v10l-9 4-9-4z"/>
    <path d="M3 7l9 4 9-4M12 11v10"/>
  </svg>`;

export const TOOLS = [
  {
    id: 'etiquetas',
    nombre: 'Generador de etiquetas',
    descripcion: 'Etiquetas con código de barras para la Brother QL-810WC',
    icono: ICONO_ETIQUETA,
    load: () => import('../../tools/etiquetas/etiquetas.js'),
  },
  {
    id: 'sku',
    nombre: 'Generador de SKU',
    descripcion: 'Crea el SKU de un producto o explica uno que ya existe',
    icono: ICONO_SKU,
    load: () => import('../../tools/sku/generador-sku.js'),
  },
  {
    id: 'dashboards',
    nombre: 'Dashboards',
    descripcion: 'Cómo van las ventas: tienda física, online y web',
    icono: ICONO_DASHBOARDS,
    load: () => import('../../tools/dashboards/dashboards.js'),
  },
  {
    id: 'inventario',
    nombre: 'Inventario',
    descripcion: 'Lo que se está acabando, lo agotado y qué pedir',
    icono: ICONO_INVENTARIO,
    load: () => import('../../tools/inventario/inventario.js'),
  },
];

export function findTool(id) {
  return TOOLS.find((t) => t.id === id) ?? null;
}
