// Arranque: PIN -> inicio -> herramienta (router por #hash).
import { isUnlocked, askPin, lock } from './pin.js';
import { TOOLS, findTool } from './tools.js';
import { isConfigured, hasSession, sessionEmail } from './supabase.js';
import { askConnect, SKIP_KEY } from './conexion.js';
import { load } from './storage.js';
import { APP_VERSION } from './config.js';

const root = document.getElementById('app');
let cleanup = null;

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderHome() {
  document.title = 'Carmen Díaz · Herramientas';
  root.innerHTML = `
    <header class="topbar">
      <h1><img class="logo" src="assets/logo/logo-color.png" alt="Lencería Carmen Díaz" width="640" height="279"></h1>
      <button type="button" class="btn btn-icono" data-salir aria-label="Bloquear">Salir</button>
    </header>
    <main class="page">
      <nav class="herramientas">
        ${TOOLS.map((t) => `
          <a class="herramienta" href="#/${t.id}">
            ${t.icono}
            <div><strong>${escapeHtml(t.nombre)}</strong><span>${escapeHtml(t.descripcion)}</span></div>
          </a>`).join('')}
      </nav>
      ${conexionHtml()}
      <p class="pie">Lencería Carmen Díaz · Valdemoro · versión ${APP_VERSION}</p>
    </main>`;
  root.querySelector('[data-salir]').addEventListener('click', () => {
    lock();
    start();
  });
  root.querySelector('[data-conectar]')?.addEventListener('click', async () => {
    await askConnect(root);
    renderHome();
  });
}

// Aviso en el inicio según si el móvil comparte la lista de tipos y marcas.
function conexionHtml() {
  if (!isConfigured()) return '';
  if (hasSession()) return `<p class="pie conexion-estado">Conectado con la tienda (${escapeHtml(sessionEmail() ?? '')})</p>`;
  return `
    <div class="tarjeta conexion-aviso">
      <p>Este móvil no está conectado con la tienda: los tipos y marcas nuevos solo se guardan aquí.</p>
      <button type="button" class="btn btn-secundario" data-conectar>Conectar</button>
    </div>`;
}

async function renderTool(tool) {
  document.title = `${tool.nombre} · Carmen Díaz`;
  root.innerHTML = `
    <header class="topbar">
      <a class="btn btn-icono" href="#/" aria-label="Volver al inicio">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
      </a>
      <h1>${escapeHtml(tool.nombre)}</h1>
    </header>
    <main class="page" id="tool"></main>`;
  try {
    const mod = await tool.load();
    cleanup = (await mod.mount(root.querySelector('#tool'))) ?? null;
  } catch (err) {
    console.error(err);
    root.querySelector('#tool').innerHTML = '<p class="mensajes"><span class="error">No se ha podido abrir la herramienta. Comprueba la conexión y vuelve a intentarlo.</span></p>';
  }
}

function route() {
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  window.scrollTo(0, 0);

  const id = location.hash.replace(/^#\/?/, '');
  const tool = id ? findTool(id) : null;
  if (tool) renderTool(tool);
  else renderHome();
}

async function start() {
  window.removeEventListener('hashchange', route);
  if (!isUnlocked()) await askPin(root);
  // Primera vez en este móvil: conectar con la cuenta de la tienda.
  if (isConfigured() && !hasSession() && !(Number(load(SKIP_KEY, 0)) > Date.now())) await askConnect(root);
  window.addEventListener('hashchange', route);
  route();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Cuando se publica una versión nueva, el service worker nuevo toma el control
  // al abrir la app; entonces se recarga una vez para usar ya los archivos nuevos.
  // (Solo si ya había uno antes: la primera instalación no recarga.)
  const habiaVersion = Boolean(navigator.serviceWorker.controller);
  let recargada = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habiaVersion || recargada) return;
    recargada = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => reg.update())
    .catch((err) => console.warn('Sin modo offline:', err));
}

start();
