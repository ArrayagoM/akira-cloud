// tests/store-actualizacion.test.js — la app instalada desde la Microsoft Store avisa cuando la Store tiene una versión nueva.
// Antes no decía nada (el actualizador de Akira está apagado en la Store y el botón "Buscar actualización" respondía que no aplicaba).
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('../main/store-actualizacion');

function assert(c, m) { if (!c) throw new Error('FAIL: ' + m); console.log('  ✅ ' + m); }
const leer = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', ...p), 'utf8');
const catalogo = (...nombres) => ({ Product: { DisplaySkuAvailabilities: [{ Sku: { Properties: { Packages: nombres.map((n) => ({ PackageFullName: n })) } } }, { Sku: { Properties: { Packages: nombres.map((n) => ({ PackageFullName: n })) } } }] } });

(async () => {
  console.log('\n[store-actualizacion] Tests:');

  // ── versiones ──
  assert(S.comparar('1.0.39', '1.0.38') === 1 && S.comparar('1.0.38.0', '1.0.38') === 0 && S.comparar('1.0.9', '1.0.38') === -1 && S.comparar('1.1.0', '1.0.99') === 1 && S.comparar('2.0.0', '1.99.99') === 1, 'compara versiones por número (1.0.9 es menor que 1.0.38, no por texto)');
  assert(S.comparar('x', '1.0.1') === null && S.comparar(undefined, '1.0.1') === null && S.comparar('1.0.1', '') === null && S.comparar('1.0.1<script>', '1.0.1') === null, 'algo que no es una versión no se compara (null)');
  assert(S.corta('1.0.38.0') === '1.0.38' && S.corta('1.0.38.2') === '1.0.38.2' && S.corta('basura') === '', 'versión corta para mostrar');

  // ── lectura del catálogo de la Store ──
  assert(S.versionDelCatalogo(catalogo('TinTechSAS.AkiraCloud_1.0.38.0_x64__zmg209e2wc3ca')) === '1.0.38', 'saca la versión publicada del nombre del paquete');
  assert(S.versionDelCatalogo(catalogo('TinTechSAS.AkiraCloud_1.0.36.0_x64__zmg209e2wc3ca', 'TinTechSAS.AkiraCloud_1.0.39.0_x64__zmg209e2wc3ca', 'TinTechSAS.AkiraCloud_1.0.9.0_x64__zmg209e2wc3ca')) === '1.0.39', 'si hay varios paquetes toma el de versión más alta');
  assert(S.versionDelCatalogo({ Products: [catalogo('A.B_2.0.1.0_x64__x').Product] }) === '2.0.1', 'también entiende la forma de respuesta con lista de productos');
  for (const roto of [null, {}, { Product: {} }, { Product: { DisplaySkuAvailabilities: [] } }, catalogo('sin-version'), catalogo('A_1.0_x64__x'), catalogo('A_1.0.x.0_x64__x'), catalogo(undefined), 'texto']) {
    assert(S.versionDelCatalogo(roto) === null, `un catálogo raro (${JSON.stringify(roto)?.slice(0, 50)}) no da ninguna versión`);
  }
  const fetchOk = async (json) => async () => ({ ok: true, json: async () => json });
  assert(await S.leerVersionStore({ fetchFn: await fetchOk(catalogo('TinTechSAS.AkiraCloud_1.0.38.0_x64__zmg209e2wc3ca')) }) === '1.0.38', 'leerVersionStore devuelve la versión');
  assert(await S.leerVersionStore({ fetchFn: async () => ({ ok: false }) }) === null && await S.leerVersionStore({ fetchFn: async () => { throw new Error('sin red'); } }) === null && await S.leerVersionStore({ fetchFn: async () => ({ ok: true, json: async () => { throw new Error('no json'); } }) }) === null && await S.leerVersionStore({ fetchFn: null }) === null, 'sin respuesta, con error de red o con una respuesta rota: null (nunca una versión inventada)');
  let urlPedida = ''; await S.leerVersionStore({ fetchFn: async (u) => { urlPedida = u; return { ok: false }; } });
  assert(urlPedida.startsWith('https://displaycatalog.mp.microsoft.com/') && urlPedida.includes('9PM7BL2V6W22'), 'consulta el catálogo oficial de Microsoft con el producto de Akira');
  assert(S.URL_TIENDA() === 'ms-windows-store://pdp/?productid=9PM7BL2V6W22', 'la dirección que abre la Store es la de la página de Akira');

  // ── vigilante ──
  const cambios = []; let version = '1.0.38'; let cae = false;
  const v = S.crearVigilante({ versionActual: '1.0.38', leer: async () => { if (cae) throw new Error('sin red'); return version; }, alCambiar: (e) => cambios.push(e), setI: () => ({ unref() {} }), setT: () => ({ unref() {} }) });
  assert(v.estado().disponible === null && v.estado().deStore === true && v.estado().versionActual === '1.0.38', 'al empezar no afirma nada (ni hay nueva ni "al día" confirmado)');
  let r = await v.buscarManual();
  assert(r.resultado === 'al-dia' && r.disponible === null && cambios.length === 1, 'la Store tiene la misma versión → "al día"');
  r = await v.buscarManual();
  assert(r.resultado === 'al-dia' && cambios.length === 1, 'si no cambió nada no se vuelve a avisar a la pantalla');
  version = '1.0.39'; r = await v.buscarManual();
  assert(r.resultado === 'tienda' && r.disponible === '1.0.39' && v.estado().disponible === '1.0.39' && cambios.length === 2 && cambios[1].disponible === '1.0.39', 'la Store publicó la 1.0.39 → "hay una versión nueva en la Store" y se avisa a la pantalla');
  cae = true; r = await v.buscarManual();
  assert(r.resultado === 'error' && v.estado().disponible === '1.0.39' && cambios.length === 2, 'si la Store no responde, no se borra ni se inventa nada: sigue lo último que se supo');
  cae = false; version = '1.0.38'; r = await v.buscarManual();
  assert(r.resultado === 'al-dia' && v.estado().disponible === null, 'si la versión instalada alcanzó a la de la Store, el aviso desaparece');
  version = '1.0.37'; r = await v.buscarManual();
  assert(r.resultado === 'al-dia', 'una versión de la Store más vieja que la instalada no se ofrece (nunca se sugiere bajar de versión)');
  let simultaneas = 0; const v2 = S.crearVigilante({ versionActual: '1.0.1', leer: async () => { simultaneas++; await new Promise((x) => setTimeout(x, 20)); return '1.0.2'; }, setI: () => ({ unref() {} }), setT: () => ({ unref() {} }) });
  await Promise.all([v2.buscarManual(), v2.buscarManual(), v2.buscarManual()]);
  assert(simultaneas === 1, 'varias consultas a la vez comparten una sola salida a la Store');
  let intervalos = []; const v3 = S.crearVigilante({ versionActual: '1.0.1', leer: async () => null, setI: (f, ms) => { intervalos.push(['cada', ms]); return { unref() {} }; }, setT: (f, ms) => { intervalos.push(['primera', ms]); return { unref() {} }; } });
  v3.iniciar(); v3.iniciar();
  assert(intervalos.length === 2 && intervalos[0][1] === 45000 && intervalos[1][1] === S.CADA_MS && S.CADA_MS === 6 * 3600 * 1000, 'pregunta a los 45 segundos de abrir y después cada 6 horas (y no se duplica si se inicia dos veces)');

  // ── cableado ──
  const idx = leer('desktop', 'main', 'index.js');
  assert(/else if \(app\.isPackaged && process\.windowsStore\)/.test(idx) && /appHooks\.actualizadorStore = require\('\.\/store-actualizacion'\)\.crearVigilante/.test(idx), 'index.js: en la versión de la Store se inicia el vigilante (en la instalada directa sigue el actualizador de siempre)');
  const srv = leer('desktop', 'main', 'local-api', 'server.js');
  assert(/appHooks\.actualizadorStore\.estado\(\)/.test(srv) && /appHooks\.actualizadorStore\.buscarManual\(\)/.test(srv), 'server.js: el estado y "Buscar actualización" responden con lo de la Store');
  assert(/app\.post\('\/api\/app\/abrir-tienda', sesion\.requerirSesion/.test(srv) && /URL_TIENDA\(\)/.test(srv), 'server.js: hay una acción para abrir la Store, protegida por sesión');
  const av = leer('frontend', 'src', 'components', 'ActualizacionAviso.jsx');
  assert(/e\.deStore && e\.disponible/.test(av) && /Abrir Microsoft Store/.test(av) && /api\.post\('\/app\/abrir-tienda'\)/.test(av) && /Hay una versión nueva de Akira en Microsoft Store/.test(av), 'la pantalla avisa y ofrece abrir la Store');
  assert(/r\.resultado === 'tienda'/.test(av) && /última versión que hay en Microsoft Store/.test(av), '"Buscar actualización" ahora dice la verdad también en la versión de la Store');
  console.log('✅ store-actualizacion: OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
