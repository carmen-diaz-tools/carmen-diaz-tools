// Conexión mínima con Supabase, sin librerías: inicio de sesión (Auth) y
// lectura/escritura de tablas (REST). La sesión se guarda en el móvil y se
// renueva sola, así que la cuenta de la tienda solo se escribe una vez.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { load, save, remove } from './storage.js';

const SESSION_KEY = 'supabase-sesion';
const TIMEOUT_MS = 8000;

export function isConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function hasSession() {
  return Boolean(load(SESSION_KEY, null)?.refresh_token);
}

export function sessionEmail() {
  return load(SESSION_KEY, null)?.email ?? null;
}

export function signOut() {
  remove(SESSION_KEY);
}

function timeoutSignal() {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
}

async function request(url, options) {
  const r = await fetch(url, { ...options, signal: timeoutSignal() });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) {
    const err = new Error(data?.error_description || data?.msg || data?.message || `Error ${r.status}`);
    err.status = r.status;
    err.code = data?.code ?? data?.error_code;
    throw err;
  }
  return data;
}

function storeSession(d) {
  save(SESSION_KEY, {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Date.now() + (d.expires_in ?? 3600) * 1000,
    email: d.user?.email ?? sessionEmail(),
  });
}

function auth(grant, body) {
  return request(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function signIn(email, password) {
  storeSession(await auth('password', { email: email.trim(), password }));
}

let refreshing = null;
async function accessToken() {
  const s = load(SESSION_KEY, null);
  if (!s?.refresh_token) {
    const err = new Error('Este móvil no está conectado con la tienda');
    err.status = 401;
    throw err;
  }
  if (s.expires_at - 60_000 > Date.now()) return s.access_token;
  refreshing ??= auth('refresh_token', { refresh_token: s.refresh_token })
    .then((d) => { storeSession(d); return d.access_token; })
    .catch((err) => {
      // Sesión caducada o anulada: hay que volver a conectar el móvil.
      if (err.status === 400 || err.status === 401) signOut();
      throw err;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

// rest('diccionario?select=*') / rest('diccionario', { method: 'POST', body })
// returnRows: en POST/DELETE devuelve las filas afectadas (para saber si había algo).
export async function rest(path, { method = 'GET', body, returnRows = false } = {}) {
  const token = await accessToken();
  return request(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(method === 'GET' ? {} : { Prefer: returnRows ? 'return=representation' : 'return=minimal' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Llama a una función de Supabase (Edge Function) con la sesión de la tienda.
export async function callFunction(name, body, timeoutMs = 30000) {
  const token = await accessToken();
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const err = new Error(data?.error || data?.message || `Error ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return data;
}
