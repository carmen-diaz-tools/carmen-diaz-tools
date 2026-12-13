// Selector propio que sustituye a un <select>. El desplegable nativo del móvil
// no avisa de una pulsación larga, así que se dibuja la lista aquí:
//  - tocar una opción la elige,
//  - mantenerla pulsada pregunta si se quiere eliminar.
//
// El <select> original se queda (oculto) como fuente de verdad: quien lo
// rellena o escucha su "change" no tiene que cambiar nada.
import { esc } from '../../app/js/ui.js';

const LONG_PRESS_MS = 550;
const MOVE_TOLERANCE = 10;

// Pregunta Sí / No en un diálogo. Resuelve true o false.
export function confirmDialog(question) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialogo confirmar';
    dlg.innerHTML = `
      <p>${esc(question)}</p>
      <div class="dialogo-botones">
        <button type="button" class="btn btn-secundario" data-respuesta="no">No</button>
        <button type="button" class="btn btn-primario" data-respuesta="si">Sí</button>
      </div>`;
    document.body.append(dlg);
    let answer = false;
    // El dedo que acaba de mantener pulsada la opción se levanta con el aviso ya
    // abierto: ese toque no cuenta. Solo vale uno que empiece dentro del aviso
    // (o el teclado, que no tiene pointerdown: e.detail === 0).
    let pressedInside = false;
    dlg.addEventListener('pointerdown', () => { pressedInside = true; });
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-respuesta]');
      if (!b || (!pressedInside && e.detail !== 0)) return;
      answer = b.dataset.respuesta === 'si';
      dlg.close();
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    dlg.showModal();
    dlg.querySelector('[data-respuesta="no"]').focus();
  });
}

// opts: { titulo, canDelete(value), deleteQuestion(value), onDelete(value) -> { ok, error } }
export function enhanceSelect(select, opts) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'selector';
  btn.id = `${select.id}-selector`;
  btn.setAttribute('aria-haspopup', 'dialog');
  select.hidden = true;
  select.after(btn);
  const label = document.querySelector(`label[for="${select.id}"]`);
  if (label) label.htmlFor = btn.id;

  const paint = () => {
    const o = select.selectedOptions[0];
    btn.textContent = o ? o.textContent : '';
    btn.classList.toggle('vacio', !select.value);
  };
  new MutationObserver(paint).observe(select, { childList: true, subtree: true, attributes: true });
  select.addEventListener('change', paint);
  paint();

  btn.addEventListener('click', () => openSheet(select, opts));
}

function openSheet(select, { titulo, canDelete, deleteQuestion, onDelete }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dialogo selector-lista';
  dlg.setAttribute('aria-label', titulo);
  document.body.append(dlg);

  const render = (error = '') => {
    const items = [...select.options].filter((o) => o.value !== '');
    dlg.innerHTML = `
      <header>
        <h2>${esc(titulo)}</h2>
        <button type="button" class="btn btn-icono" data-cerrar aria-label="Cerrar">✕</button>
      </header>
      <ul role="listbox">
        ${items.map((o) => `
          <li><button type="button" role="option" class="selector-opcion${canDelete(o.value) ? ' borrable' : ''}"
            aria-selected="${o.value === select.value}" data-valor="${esc(o.value)}">${esc(o.textContent)}</button></li>`).join('')}
      </ul>
      <p class="mensajes">${error ? `<span class="error">${esc(error)}</span>` : ''}</p>
      <p class="ayuda">Mantén pulsada una opción para eliminarla.</p>`;
  };
  render();

  const choose = (value) => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    dlg.close();
  };

  let busy = false;
  async function askDelete(value) {
    if (busy || !canDelete(value)) return;
    busy = true;
    if (navigator.vibrate) navigator.vibrate(30);
    const yes = await confirmDialog(deleteQuestion(value));
    if (yes) {
      const r = await onDelete(value);
      if (dlg.open) render(r.ok ? '' : r.error);
    }
    busy = false;
  }

  // Pulsación larga
  let timer = null;
  let start = null;
  let fired = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  dlg.addEventListener('pointerdown', (e) => {
    fired = false;
    const opt = e.target.closest('.selector-opcion.borrable');
    if (!opt) return;
    start = { x: e.clientX, y: e.clientY };
    cancel();
    timer = setTimeout(() => { fired = true; timer = null; askDelete(opt.dataset.valor); }, LONG_PRESS_MS);
  });
  dlg.addEventListener('pointermove', (e) => {
    if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE) cancel();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) dlg.addEventListener(type, cancel);
  dlg.addEventListener('scroll', cancel, true);
  // Android lanza "contextmenu" con la pulsación larga y el ordenador con el botón derecho.
  dlg.addEventListener('contextmenu', (e) => {
    const opt = e.target.closest('.selector-opcion');
    if (!opt) return;
    e.preventDefault();
    if (!fired) { cancel(); fired = true; askDelete(opt.dataset.valor); }
  });

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-cerrar]')) { dlg.close(); return; }
    const opt = e.target.closest('.selector-opcion');
    if (!opt) return;
    if (fired) { fired = false; return; } // el toque que acaba una pulsación larga no elige
    choose(opt.dataset.valor);
  });
  dlg.addEventListener('close', () => dlg.remove());

  dlg.showModal();
  dlg.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
}
