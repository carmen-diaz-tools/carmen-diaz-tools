// Configuración general de la app.

// Hash del PIN de acceso (nunca el PIN en claro).
// Para cambiarlo: node scripts/pin-hash.js 123456  y pega aquí el resultado.
// Ojo: el código de la app es público, así que el PIN solo evita entradas por
// casualidad. No protege datos; cuando haya datos (Supabase) irán con login real.
export const PIN_HASH = '0374ea550d574fb81dc434e122624f8813ef4311667aae44636dce26705c2c65';
export const PIN_LENGTH = 6;

// Días que un dispositivo recuerda el PIN.
export const PIN_REMEMBER_DAYS = 30;

export const APP_NAME = 'Carmen Díaz · Herramientas';

// Versión publicada (sube a la vez que VERSION en sw.js). Sale al pie del inicio.
export const APP_VERSION = '6';

// Base de datos compartida (Supabase): lista de tipos y marcas común a todos
// los móviles. Pasos para crearla en docs/supabase.md.
// La clave "anon"/"publishable" es pública por diseño: lo que protege los datos
// es el inicio de sesión con la cuenta de la tienda y las reglas (RLS) de la
// base de datos. Nunca pongas aquí la clave "service_role" ni la "secret".
// Mientras estén vacías, cada móvil guarda su propia lista.
export const SUPABASE_URL = 'https://vrijvqnrupeydqehofzb.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_ChRB3ETOv6xjkDwduU3vig_8RoqJzH4';
