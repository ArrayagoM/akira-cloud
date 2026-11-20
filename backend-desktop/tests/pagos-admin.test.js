// tests/pagos-admin.test.js — panel de administrador: diagnóstico del cobro y reconciliación con Mercado Pago (CAM-025).
// Solo admin. El diagnóstico NUNCA devuelve el token ni el secreto. La reconciliación por defecto solo MIRA; activa únicamente con { aplicar: true }
// y solo los pagos aprobados de suscripciones de Akira que no estén registrados. Mercado Pago, la base y la activación están simulados.
'use strict';
process.env.JWT_SECRET = 'secreto-de-prueba-largo-largo-largo-123';
const passport = require('passport');
const cobro = require('../lib/cobro');
const { assert, inyectar, logCapturado, servir, fijarIp, consulta } = require('./_ayuda');

inyectar('config/logger.js', logCapturado());
const SESIONES = { admin: { _id: 'adm1', rol: 'admin', status: 'activo' }, user: { _id: 'u1', rol: 'user', status: 'activo' } };
passport.authenticate = (_estrategia, _op, cb) => (req, res, next) => { const u = SESIONES[req.headers['x-test-sesion']] || null; cb(null, u, u ? undefined : { message: 'Token inválido o expirado' }); };

const logsRegistrados = []; let avisosEnBase = [];
inyectar('models/Log.js', { registrar: async (x) => { logsRegistrados.push(x); }, find: () => consulta(avisosEnBase), countDocuments: async () => 0 });
inyectar('models/User.js', { find: () => consulta([]), countDocuments: async () => 0 });
inyectar('models/Referido.js', {});
inyectar('services/bot.manager.js', {});
inyectar('models/Device.js', { find: () => consulta([]), countDocuments: async () => 0, distinct: async () => [] });

let pagosRegistrados = []; let totalPagos = 0;
inyectar('models/Pago.js', { find: () => consulta(pagosRegistrados), countDocuments: async () => totalPagos });

// Router de suscripciones de mentira: solo lo que usa el panel (mpRequest, parsearExternalReference, PLANES, activarPlanYProcesarReferido)
const consultasMp = []; let respuestaMp = null; const activaciones = [];
const ID = '507f1f77bcf86cd799439011'; const ID2 = '507f1f77bcf86cd799439022';
const parsear = (ref) => { const p = String(ref || '').split('|'); return { userId: p[0] || '', planKey: p[1] || '', periodo: p[2] || 'mensual', descuentoAplicado: parseInt(p[3], 10) || 0 }; };
inyectar('routes/subscription.routes.js', Object.assign(require('express').Router(), {
  mpRequest: async (ruta) => { consultasMp.push(ruta); const r = respuestaMp(ruta); if (r instanceof Error) throw r; return r; },
  parsearExternalReference: parsear, PLANES: cobro.armarPlanes(),
  activarPlanYProcesarReferido: async (a) => { activaciones.push(a); return a.pago.id === 3 ? { activado: false, motivo: 'monto', detalle: 'Pagó $1' } : { activado: true }; },
}));

const pagoMp = (id, ref, extra = {}) => ({ id, status: 'approved', transaction_amount: 49000, currency_id: 'ARS', date_approved: '2026-11-18T10:00:00.000-03:00', payer: { email: `p${id}@x.com` }, external_reference: ref, ...extra });

(async () => {
  console.log('\n[pagos-admin] Tests:');
  const admin = await servir('/api/admin', require('../routes/admin.routes'), { antes: [fijarIp] });
  const como = (s, extra = {}) => ({ headers: { 'x-test-sesion': s }, ...extra });
  const post = (s, cuerpo) => ({ metodo: 'POST', cuerpo, headers: { 'x-test-sesion': s } });

  // ── acceso ──
  respuestaMp = () => ({ id: 1 });
  for (const [metodo, ruta] of [['GET', '/pagos/diagnostico'], ['POST', '/pagos/reconciliar']]) {
    let r = await admin.llamar(ruta, { metodo, cuerpo: metodo === 'POST' ? {} : undefined });
    assert(r.status === 401 && consultasMp.length === 0, `${ruta} sin sesión: 401 y no se consulta a Mercado Pago`);
    r = await admin.llamar(ruta, { metodo, cuerpo: metodo === 'POST' ? {} : undefined, headers: { 'x-test-sesion': 'user' } });
    assert(r.status === 403 && consultasMp.length === 0 && activaciones.length === 0, `${ruta} con un usuario común: 403 y no se consulta ni se activa nada`);
  }

  // ── diagnóstico ──
  process.env.MP_PLATFORM_ACCESS_TOKEN = 'APP_USR-token-super-secreto-123'; process.env.MP_PLATFORM_WEBHOOK_SECRET = 'secreto-webhook-ultra-privado';
  process.env.BACKEND_URL = 'https://akira-licencias.vercel.app/'; process.env.FRONTEND_URL = 'https://akiracloud.lat'; delete process.env.MP_WEBHOOK_FIRMA_ESTRICTA;
  respuestaMp = (ruta) => (ruta === '/users/me' ? { id: 555, nickname: 'AKIRA CLOUD', site_id: 'MLA', email: 'dueno@privado.com' } : new Error('ruta inesperada'));
  avisosEnBase = [{ createdAt: new Date('2026-11-19T12:00:00Z'), nivel: 'info', mensaje: 'Aviso de Mercado Pago · pago 1 · recibido', userId: 'no-debe-salir' }]; totalPagos = 2;
  let r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.status === 200 && consultasMp.length === 1 && consultasMp[0] === '/users/me', 'diagnóstico: una sola consulta a Mercado Pago, a la cuenta conectada');
  assert(r.body.configuracion.tokenMercadoPago === true && r.body.configuracion.secretoWebhook === true && r.body.configuracion.tokenDePrueba === false && r.body.configuracion.firmaEstricta === false, 'dice que hay token y secreto, que no es de prueba y que la firma no es estricta');
  assert(r.body.mercadoPago.conectado === true && r.body.mercadoPago.cuentaId === 555 && r.body.mercadoPago.apodo === 'AKIRA CLOUD' && r.body.mercadoPago.pais === 'MLA' && r.body.mercadoPago.cuentaDePrueba === false, 'muestra la cuenta conectada (id, apodo, país)');
  assert(r.body.urlDeAvisos === 'https://akira-licencias.vercel.app/api/subscriptions/webhook' && r.body.configuracion.backendUrl.https === true && r.body.configuracion.backendUrl.host === 'akira-licencias.vercel.app', 'muestra la URL a la que Mercado Pago tiene que avisar (la del checkout)');
  assert(r.body.pagosRegistrados === 2 && r.body.ultimosAvisos.length === 1 && /recibido/.test(r.body.ultimosAvisos[0].mensaje) && r.body.problemas.length === 0, 'trae los últimos avisos anotados, la cantidad de pagos y ningún problema');
  assert(!/APP_USR|super-secreto|ultra-privado|dueno@privado|no-debe-salir/.test(r.texto), 'la respuesta NO contiene el token, el secreto, el email de la cuenta ni datos internos');

  respuestaMp = () => Object.assign(new Error('invalid access token'), { status: 401, mpResponse: { message: 'invalid access token' } });
  r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.status === 200 && r.body.mercadoPago.conectado === false && r.body.mercadoPago.http === 401 && r.body.problemas.some((p) => /no aceptó el token/.test(p)) && !/APP_USR/.test(r.texto), 'si Mercado Pago rechaza el token: lo dice como problema, sin mostrar el token');
  respuestaMp = () => ({ id: 9, nickname: 'TESTUSER12345', site_id: 'MLA' });
  r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.body.mercadoPago.cuentaDePrueba === true && r.body.problemas.some((p) => /PRUEBA/.test(p)), 'cuenta de prueba: lo marca como problema');
  process.env.MP_PLATFORM_ACCESS_TOKEN = 'TEST-123'; consultasMp.length = 0;
  r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.body.configuracion.tokenDePrueba === true && r.body.problemas.some((p) => /PRUEBA/.test(p)), 'token que empieza con TEST-: lo marca como problema');
  delete process.env.MP_PLATFORM_ACCESS_TOKEN; consultasMp.length = 0;
  r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.status === 200 && consultasMp.length === 0 && r.body.configuracion.tokenMercadoPago === false && r.body.problemas.some((p) => /Falta MP_PLATFORM_ACCESS_TOKEN/.test(p)), 'sin token: no consulta a Mercado Pago y avisa que falta');
  process.env.MP_PLATFORM_ACCESS_TOKEN = 'APP_USR-otro'; respuestaMp = () => ({ id: 1, nickname: 'AKIRA', site_id: 'MLA' });
  process.env.BACKEND_URL = 'https://akira-cloud.onrender.com';
  r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.body.problemas.some((p) => /Render/.test(p)), 'BACKEND_URL apuntando a Render: lo marca como problema');
  process.env.BACKEND_URL = 'http://localhost:3000';
  r = await admin.llamar('/pagos/diagnostico', como('admin'));
  assert(r.body.configuracion.backendUrl.https === false && r.body.problemas.some((p) => /https/.test(p)), 'BACKEND_URL local o sin https: lo marca como problema');
  process.env.BACKEND_URL = 'https://akira-licencias.vercel.app';

  // ── reconciliación ──
  consultasMp.length = 0; activaciones.length = 0; logsRegistrados.length = 0;
  const ref = (u, plan = 'pro', per = 'mensual', d = 0) => `${u}|${plan}|${per}|${d}`;
  const resultados = [
    pagoMp(1, ref(ID)),                                   // ya registrado
    pagoMp(2, ref(ID2, 'basico'), { transaction_amount: 21000 }), // faltante
    pagoMp(3, ref(ID2)),                                  // faltante pero el monto no alcanza (lo decide activarPlan...)
    pagoMp(4, 'cobro-de-otra-cosa'),                      // no es de Akira
    pagoMp(5, ref(ID, 'plan-raro')),                      // plan que no existe
    pagoMp(6, ref('no-es-id')),                           // userId inválido
  ];
  respuestaMp = (ruta) => ({ paging: {}, results: ruta.includes('offset=0') ? resultados : [] });
  pagosRegistrados = [{ mpPagoId: '1' }];
  r = await admin.llamar('/pagos/reconciliar', post('admin', {}));
  assert(r.status === 200 && r.body.aplicar === false && r.body.dias === 30 && activaciones.length === 0, 'por defecto solo MIRA (30 días): no activa nada');
  assert(r.body.revisadosEnMercadoPago === 6 && r.body.deSuscripcion === 3 && r.body.registrados === 1 && r.body.faltantes === 2, 'revisa 6 pagos, 3 son de suscripciones de Akira, 1 registrado y 2 faltantes (los que no son de Akira o tienen datos raros se dejan de lado)');
  assert(r.body.pagos.find((x) => x.pagoId === '1').estado === 'registrado' && r.body.pagos.find((x) => x.pagoId === '2').estado === 'faltante' && r.body.pagos.find((x) => x.pagoId === '2').plan === 'basico' && r.body.pagos.find((x) => x.pagoId === '2').email === 'p2@x.com', 'cada pago dice su estado, plan, monto y email');
  assert(/^\/v1\/payments\/search\?.*begin_date=NOW-30DAYS&end_date=NOW&status=approved&limit=100&offset=0$/.test(consultasMp[0]) && consultasMp.length === 1, 'la búsqueda pide solo pagos aprobados de los últimos 30 días (y como hay menos de 100 no pide más páginas)');
  assert(logsRegistrados.length === 0, 'mirar no deja ninguna anotación de acción del administrador');

  activaciones.length = 0; logsRegistrados.length = 0;
  r = await admin.llamar('/pagos/reconciliar', post('admin', { aplicar: 'true' }));
  assert(r.body.aplicar === false && activaciones.length === 0, '"aplicar" tiene que ser exactamente true: un texto no activa nada');
  r = await admin.llamar('/pagos/reconciliar', post('admin', { aplicar: true, dias: 7 }));
  assert(r.status === 200 && r.body.aplicar === true && activaciones.length === 2 && activaciones.every((a) => a.userId === ID2) && activaciones.map((a) => a.pago.id).sort().join() === '2,3', 'con aplicar: true se intenta activar SOLO los faltantes (nunca el ya registrado)');
  assert(activaciones[0].planKey === 'basico' && activaciones[0].periodo === 'mensual' && activaciones[0].planInfo.precio === 21000 && activaciones[0].descuentoAplicado === 0, 'se activa con el plan, período y descuento que dice la referencia del pago');
  assert(r.body.pagos.find((x) => x.pagoId === '2').resultado === 'activado' && r.body.pagos.find((x) => x.pagoId === '3').resultado === 'monto' && /Pagó \$1/.test(r.body.pagos.find((x) => x.pagoId === '3').detalle), 'informa qué pasó con cada uno (activado, o por qué no)');
  assert(logsRegistrados.some((l) => l.tipo === 'admin_action' && /Reconciliación de pagos \(7 días\): 2 faltantes, 1 activados/.test(l.mensaje)) && /NOW-7DAYS/.test(consultasMp[consultasMp.length - 1]), 'queda anotada como acción del administrador, con los días pedidos');

  // tope de días y datos raros
  consultasMp.length = 0;
  await admin.llamar('/pagos/reconciliar', post('admin', { dias: 5000 }));
  assert(/NOW-90DAYS/.test(consultasMp[0]), 'los días se acotan a 90');
  consultasMp.length = 0;
  for (const raro of [-5, 0, 'abc', null, { $gt: 1 }, '7; DROP', [1]]) await admin.llamar('/pagos/reconciliar', post('admin', { dias: raro }));
  assert(consultasMp.length === 7 && consultasMp.every((c) => /^\/v1\/payments\/search\?[A-Za-z0-9_.=&:%+\-]+$/.test(c) && /NOW-(1|30|7)DAYS/.test(c)), 'días raros (negativo, cero, texto, objeto): se usa un valor válido y la consulta nunca lleva texto del pedido');

  // paginación
  consultasMp.length = 0;
  const cien = Array.from({ length: 100 }, (_, i) => pagoMp(1000 + i, 'otra-cosa'));
  respuestaMp = (ruta) => ({ results: ruta.includes('offset=0') ? cien : ruta.includes('offset=100') ? [pagoMp(2000, ref(ID2))] : [] });
  r = await admin.llamar('/pagos/reconciliar', post('admin', {}));
  assert(consultasMp.length === 2 && r.body.revisadosEnMercadoPago === 101 && r.body.faltantes === 1, 'si la primera página trae 100, pide la siguiente y las junta');
  consultasMp.length = 0; respuestaMp = () => ({ results: cien });
  r = await admin.llamar('/pagos/reconciliar', post('admin', {}));
  assert(consultasMp.length === 3 && r.body.revisadosEnMercadoPago === 300, 'nunca pide más de 3 páginas (300 pagos)');

  // Mercado Pago caído
  respuestaMp = () => Object.assign(new Error('boom con TOKEN-SECRETO'), { status: 500 }); activaciones.length = 0;
  r = await admin.llamar('/pagos/reconciliar', post('admin', { aplicar: true }));
  assert(r.status === 500 && activaciones.length === 0 && !/TOKEN-SECRETO|boom/.test(r.texto), 'si Mercado Pago no responde: 500 con mensaje genérico, sin activar nada ni mostrar el error interno');
  // respuesta rara
  respuestaMp = () => ({ nada: true });
  r = await admin.llamar('/pagos/reconciliar', post('admin', {}));
  assert(r.status === 200 && r.body.revisadosEnMercadoPago === 0 && r.body.faltantes === 0, 'una respuesta sin resultados no rompe: 0 pagos');

  // ── saldo y facturado con Akira ──
  let r2 = await admin.llamar('/pagos/mercadopago');
  assert(r2.status === 401, '/pagos/mercadopago sin sesión: 401');
  r2 = await admin.llamar('/pagos/mercadopago', como('user'));
  assert(r2.status === 403, '/pagos/mercadopago con un usuario común: 403');
  const saldoTodo = Date.now();
  const mas = (dias) => new Date(saldoTodo + dias * 86400000).toISOString();
  const detalle = (neto) => ({ net_received_amount: neto });
  const pagosSaldo = [
    pagoMp(11, ref(ID), { transaction_amount: 49000, transaction_details: detalle(46500), money_release_date: mas(-3), date_approved: '2026-11-01T10:00:00.000-03:00' }),   // ya liberado
    pagoMp(12, ref(ID2, 'basico'), { transaction_amount: 21000, transaction_details: detalle(19900), money_release_date: mas(10), date_approved: '2026-11-18T10:00:00.000-03:00' }), // a liberar
    pagoMp(13, ref(ID2), { transaction_amount: 49000, fee_details: [{ type: 'mercadopago_fee', amount: 2000 }], money_release_date: mas(-1), date_approved: '2026-11-10T10:00:00.000-03:00' }), // neto = bruto - comisiones
    pagoMp(14, ref(ID), { transaction_amount: 49000, transaction_amount_refunded: 49000 }), // devuelto: no cuenta
    pagoMp(15, 'cobro-de-un-cliente-del-bot', { transaction_amount: 99999 }),                // no es de Akira: no cuenta
  ];
  process.env.MP_PLATFORM_ACCESS_TOKEN = 'APP_USR-token-super-secreto-123'; consultasMp.length = 0;
  respuestaMp = (ruta) => {
    if (ruta === '/users/me') return { id: 555, nickname: 'AKIRA CLOUD', site_id: 'MLA', email: 'dueno@privado.com' };
    if (ruta === '/users/555/mercadopago_account/balance') return { total_amount: 1500.5, available_balance: 1000, unavailable_balance: 500.5, currency_id: 'ARS' };
    return { results: ruta.includes('offset=0') ? pagosSaldo : [] };
  };
  pagosRegistrados = [{ mpPagoId: '11', monto: 49000 }, { mpPagoId: '12', monto: 21000 }];
  r2 = await admin.llamar('/pagos/mercadopago', como('admin'));
  assert(r2.status === 200 && r2.body.cuenta.id === 555 && r2.body.saldo.disponible === true && r2.body.saldo.total === 1500.5 && r2.body.saldo.paraRetirar === 1000 && r2.body.saldo.aLiberar === 500.5 && r2.body.saldo.moneda === 'ARS', 'muestra el saldo de la cuenta: total, para retirar y a liberar');
  assert(consultasMp[0] === '/users/me' && consultasMp[1] === '/users/555/mercadopago_account/balance' && /NOW-90DAYS/.test(consultasMp[2]), 'consulta la cuenta, su saldo y los pagos de los últimos 90 días (por defecto)');
  const a = r2.body.akira;
  assert(a.pagos === 3 && a.bruto === 119000 && a.neto === 46500 + 19900 + 47000 && a.comisiones === 119000 - (46500 + 19900 + 47000), 'facturado con Akira: 3 pagos de suscripción, bruto, neto y comisiones (neto = el que informa Mercado Pago, o bruto menos comisiones)');
  assert(a.netoLiberado === 46500 + 47000 && a.netoALiberar === 19900 && new Date(a.proximaLiberacion).getTime() > saldoTodo && a.devueltos === 1, 'separa lo ya liberado de lo que falta liberar, cuenta aparte los devueltos y NO suma el cobro que no es de Akira');
  assert(a.primerPago === '2026-11-01T10:00:00.000-03:00' && a.ultimoPago === '2026-11-18T10:00:00.000-03:00' && a.incompleto === false, 'primer y último pago, y avisa que la lectura está completa');
  assert(r2.body.registrado.pagos === 2 && r2.body.registrado.monto === 70000, 'compara con lo que Akira tiene registrado en sus ingresos');
  assert(!/APP_USR|super-secreto|dueno@privado|p11@x\.com/.test(r2.texto), 'la respuesta no contiene el token, el email de la cuenta ni los emails de los pagadores');

  // Mercado Pago no deja leer el saldo: igual se informa lo facturado
  respuestaMp = (ruta) => {
    if (ruta === '/users/me') return { id: 555, nickname: 'AKIRA CLOUD', site_id: 'MLA' };
    if (ruta.endsWith('/balance')) throw Object.assign(new Error('forbidden'), { status: 403 });
    return { results: ruta.includes('offset=0') ? pagosSaldo : [] };
  };
  r2 = await admin.llamar('/pagos/mercadopago?dias=30', como('admin'));
  assert(r2.status === 200 && r2.body.saldo.disponible === false && /no deja leer el saldo/.test(r2.body.saldo.motivo) && r2.body.akira.pagos === 3, 'si Mercado Pago no deja leer el saldo con esa credencial: lo dice y el resto de los datos sigue saliendo');
  assert(/NOW-30DAYS/.test(consultasMp[consultasMp.length - 1]), 'los días del pedido se usan en la búsqueda');
  respuestaMp = (ruta) => (ruta === '/users/me' ? { id: 555 } : ruta.endsWith('/balance') ? { currency_id: 'ARS' } : { results: [] });
  r2 = await admin.llamar('/pagos/mercadopago', como('admin'));
  assert(r2.status === 200 && r2.body.saldo.disponible === false && r2.body.akira.pagos === 0 && r2.body.akira.bruto === 0, 'saldo sin números y sin pagos: no inventa nada (todo en cero, saldo "no disponible")');
  respuestaMp = (ruta) => (ruta === '/users/me' ? { nickname: 'SIN-ID' } : { results: [] });
  r2 = await admin.llamar('/pagos/mercadopago', como('admin'));
  assert(r2.status === 200 && r2.body.saldo.disponible === false, 'si la cuenta no trae id: no se consulta el saldo');
  consultasMp.length = 0;
  respuestaMp = (ruta) => (ruta === '/users/me' ? { id: 555 } : ruta.endsWith('/balance') ? { total_amount: 1 } : { results: Array.from({ length: 100 }, (_, i) => pagoMp(3000 + i, ref(ID2), { transaction_details: detalle(1) })) });
  r2 = await admin.llamar('/pagos/mercadopago?dias=9999', como('admin'));
  assert(r2.body.akira.incompleto === true && r2.body.akira.pagos === 300 && /NOW-365DAYS/.test(consultasMp[consultasMp.length - 1]), 'con más de 300 pagos avisa que la lectura puede estar incompleta, y los días se acotan a 365');
  respuestaMp = () => Object.assign(new Error('boom con APP_USR-secreto'), { status: 500 });
  r2 = await admin.llamar('/pagos/mercadopago', como('admin'));
  assert(r2.status === 500 && !/boom|APP_USR/.test(r2.texto), 'si Mercado Pago no responde: 500 genérico, sin el error interno');
  delete process.env.MP_PLATFORM_ACCESS_TOKEN; consultasMp.length = 0;
  r2 = await admin.llamar('/pagos/mercadopago', como('admin'));
  assert(r2.status === 503 && consultasMp.length === 0, 'sin credenciales en el servidor: 503 y no se consulta nada');

  await admin.cerrar();
  console.log('✅ pagos-admin: OK');
})().catch((e) => { console.error(e.message, e.stack); process.exit(1); });
