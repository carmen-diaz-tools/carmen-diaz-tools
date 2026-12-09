// Utilidades de interfaz compartidas por las herramientas.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// list: [['ok' | 'aviso' | 'error', texto], ...]
export function messages(list) {
  return list.map(([type, text]) => `<span class="${type}">${esc(text)}</span>`).join('');
}

// Carga una hoja de estilos una sola vez.
export function loadStyles(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
}

// Copia un texto y lo indica en el botón durante un momento.
export async function copyWithFeedback(btn, text) {
  const original = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Copiado';
  } catch {
    btn.textContent = 'No se pudo copiar';
  }
  setTimeout(() => { btn.textContent = original; }, 1500);
}
