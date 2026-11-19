// main/store-actualizacion.js
// Aviso de versión nueva para la app instalada desde la Microsoft Store.
// La versión de la Store no usa el actualizador de Akira (las actualizaciones las hace la propia Store), así que antes la app no
// avisaba nada: ni que había una versión nueva ni que no la había. Acá se le pregunta a la Store (catálogo público de Microsoft)
// cuál es la versión PUBLICADA y, si es más nueva que la instalada, la app lo dice y ofrece abrir la Store en la página de Akira.
// Se usa la versión realmente publicada en la Store (no la del instalador directo), así nunca se avisa de una versión que la Store
// todavía no tiene (la certificación tarda 1 a 3 días hábiles).
'use strict';

const ID_PRODUCTO = '9PM7BL2V6W22';
const URL_CATALOGO = (id = ID_PRODUCTO) => `https://displaycatalog.mp.microsoft.com/v7.0/products/${id}?market=AR&languages=es-AR&catalogIds=`;
const URL_TIENDA = (id = ID_PRODUCTO) => `ms-windows-store://pdp/?productid=${id}`;
const CADA_MS = 6 * 3600 * 1000; // se pregunta al abrir y cada 6 horas

// "1.0.38.0" → [1,0,38,0]. null si no es una versión.
const partes = (v) => { const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?$/.exec(String(v || '').trim()); return m ? [+m[1], +m[2], +m[3], +(m[4] || 0)] : null; };
// -1 | 0 | 1, o null si alguna no es una versión.
function comparar(a, b) {
  const x = partes(a); const y = partes(b); if (!x || !y) return null;
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
// Versión corta para mostrar: "1.0.38.0" → "1.0.38".
const corta = (v) => { const p = partes(v); return p ? (p[3] ? p.join('.') : p.slice(0, 3).join('.')) : ''; };

// Del catálogo de la Store saca la versión más nueva publicada de los paquetes de Akira ("TinTechSAS.AkiraCloud_1.0.38.0_x64__…").
function versionDelCatalogo(j) {
  const prod = (j && (j.Product || (j.Products && j.Products[0]))) || null;
  if (!prod) return null;
  let mejor = null;
  for (const d of prod.DisplaySkuAvailabilities || []) {
    for (const k of (d && d.Sku && d.Sku.Properties && d.Sku.Properties.Packages) || []) {
      const m = /^[A-Za-z0-9.\-]+_(\d{1,4}\.\d{1,4}\.\d{1,4}\.\d{1,4})_/.exec(String(k && k.PackageFullName || ''));
      if (m && (!mejor || comparar(m[1], mejor) === 1)) mejor = m[1];
    }
  }
  return mejor ? corta(mejor) : null;
}

async function leerVersionStore({ fetchFn = (typeof fetch === 'function' ? fetch : null), id = ID_PRODUCTO, timeoutMs = 8000 } = {}) {
  if (!fetchFn) return null;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const r = await fetchFn(URL_CATALOGO(id), { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined });
    if (!r.ok) return null;
    return versionDelCatalogo(await r.json());
  } catch { return null; } finally { if (timer) clearTimeout(timer); }
}

// Vigilante: consulta al abrir y cada 6 h. Estado: { versionActual, disponible: '1.0.39' | null, deStore: true, consultado }.
// Si la Store no responde no se afirma nada (ni "hay nueva" ni "estás al día").
function crearVigilante({ versionActual, leer = leerVersionStore, alCambiar = () => {}, log = () => {}, setI = setInterval, clearI = clearInterval, setT = setTimeout, ahora = () => Date.now(), cadaMs = CADA_MS, primeraMs = 45000 } = {}) {
  let disponible = null; let consultado = null; let timer = null; let primera = null; let ocupado = null;

  const estado = () => ({ versionActual, disponible, deStore: true, tiendaConsultada: consultado, idProducto: ID_PRODUCTO });

  async function consultar() {
    if (ocupado) return ocupado;
    ocupado = (async () => {
      let v = null;
      try { v = await leer(); } catch (e) { log('[store-actualizacion] no se pudo consultar:', e && e.message); }
      if (!v) return { resultado: 'error', ...estado() }; // sin respuesta: no se toca lo último que se supo
      const nueva = comparar(v, versionActual) === 1 ? v : null;
      const cambio = nueva !== disponible || consultado === null;
      disponible = nueva; consultado = new Date(ahora()).toISOString();
      if (cambio) { try { alCambiar(estado()); } catch { /* el aviso no puede romper nada */ } }
      return { resultado: nueva ? 'tienda' : 'al-dia', ...estado() };
    })().finally(() => { ocupado = null; });
    return ocupado;
  }

  function iniciar() {
    if (timer) return;
    primera = setT(() => { consultar().catch(() => {}); }, primeraMs); primera.unref?.();
    timer = setI(() => { consultar().catch(() => {}); }, cadaMs); timer.unref?.();
  }
  function detener() { if (timer) { clearI(timer); timer = null; } if (primera) { clearTimeout(primera); primera = null; } }
  return { iniciar, detener, estado, buscarManual: consultar };
}

module.exports = { ID_PRODUCTO, URL_CATALOGO, URL_TIENDA, CADA_MS, comparar, corta, versionDelCatalogo, leerVersionStore, crearVigilante };
