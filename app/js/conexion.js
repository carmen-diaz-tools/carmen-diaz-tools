// Pantalla para conectar el móvil con la cuenta de la tienda (Supabase).
// Se hace una vez por móvil; después la sesión se renueva sola.
import { signIn } from './supabase.js';
import { save } from './storage.js';
import { esc } from './ui.js';

// Si se pulsa "Ahora no", no se vuelve a preguntar al abrir la app durante estos días.
const SKIP_KEY = 'conexion-omitida-hasta';
const SKIP_DAYS = 7;

export { SKIP_KEY };

// Resuelve true si se conecta y false si se pulsa "Ahora no".
export function askConnect(root) {
  return new Promise((resolve) => {
    root.innerHTML = `
      <main class="pin conexion">
        <img src="assets/icons/icon-512.png" alt="" width="120" height="120">
        <div>
          <h1>Conectar este móvil</h1>
          <p class="ayuda">Con la cuenta de la tienda, los tipos y marcas que añadáis se comparten entre todos los móviles. Solo hay que hacerlo una vez.</p>
        </div>
        <form class="tarjeta conexion-form" novalidate>
          <div class="campo">
            <label for="conEmail">Email de la tienda</label>
            <input id="conEmail" type="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" required>
          </div>
          <div class="campo">
            <label for="conPass">Contraseña</label>
            <input id="conPass" type="password" autocomplete="current-password" required>
          </div>
          <div class="mensajes" data-msg role="alert"></div>
          <button type="submit" class="btn btn-primario btn-bloque">Conectar</button>
          <button type="button" class="btn btn-secundario btn-bloque" data-omitir>Ahora no</button>
        </form>
      </main>`;

    const form = root.querySelector('form');
    const msg = root.querySelector('[data-msg]');
    const submit = form.querySelector('[type="submit"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = form.querySelector('#conEmail').value;
      const pass = form.querySelector('#conPass').value;
      if (!email.trim() || !pass) {
        msg.innerHTML = '<span class="error">Escribe el email y la contraseña.</span>';
        return;
      }
      submit.disabled = true;
      submit.textContent = 'Conectando…';
      msg.innerHTML = '';
      try {
        await signIn(email, pass);
        resolve(true);
      } catch (err) {
        const texto = err.status === 400 || err.status === 401
          ? 'Email o contraseña incorrectos.'
          : `No se ha podido conectar. Comprueba la conexión a internet. (${err.message})`;
        msg.innerHTML = `<span class="error">${esc(texto)}</span>`;
        submit.disabled = false;
        submit.textContent = 'Conectar';
      }
    });

    root.querySelector('[data-omitir]').addEventListener('click', () => {
      save(SKIP_KEY, Date.now() + SKIP_DAYS * 864e5);
      resolve(false);
    });
  });
}
