// utils/origen.js
// De dónde vino la visita (?r=tiktok, ?r=facebook...). Se guarda la primera vez que aparece
// en la URL (Landing, /descargar, cualquier página) y se usa después al registrarse, aunque
// la persona haya navegado varias páginas antes de crear la cuenta. Espejo de
// backend-desktop/lib/descargas.js (limpiarOrigen): mismo criterio (el servidor vuelve a
// limpiarlo igual, así que un valor raro acá no es un problema de seguridad).
const CLAVE = 'akira_origen';
const limpiarOrigen = (r) => { const s = String(r ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30); return s || ''; };

export function capturarOrigen() {
  try {
    const r = limpiarOrigen(new URLSearchParams(window.location.search).get('r'));
    if (r && !localStorage.getItem(CLAVE)) localStorage.setItem(CLAVE, r);
  } catch { /* localStorage puede fallar en navegación privada: no es crítico */ }
}

export function obtenerOrigen() {
  try { return localStorage.getItem(CLAVE) || 'directo'; }
  catch { return 'directo'; }
}
