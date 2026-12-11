// routes/admin.routes.js
'use strict';

const router     = require('express').Router();
const { body, validationResult } = require('express-validator');
const User       = require('../models/User');
const Log        = require('../models/Log');
const Referido   = require('../models/Referido');
const Device     = require('../models/Device');
const botManager = require('../services/bot.manager');
const { requireAuth, requireAdmin, generarJWT } = require('../middleware/auth');
const logger     = require('../config/logger');
const R          = require('../lib/referidos');
const { responderError } = require('../lib/errores');
const { escaparRegex } = require('../lib/regex-seguro');

// Todas las rutas requieren auth + admin
router.use(requireAuth, requireAdmin);

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/dashboard
// ─────────────────────────────────────────────────────────────
// Uso de la app por pantalla (solo de quienes activaron las estadísticas): qué se usa y qué no
router.get('/uso', async (req, res) => {
  try {
    res.json(await require('../services/uso.service').resumenAdmin({ UsoDia: require('../models/UsoDia'), Device, dias: req.query.dias }));
  } catch (e) { logger.error('[Admin] uso: ' + e.message); res.status(500).json({ error: 'No se pudo calcular el uso' }); }
});

// Ingresos por suscripciones: lo cobrado (pagos aprobados que activaron un plan), por mes y por plan, y las suscripciones vigentes
router.get('/ingresos', async (req, res) => {
  try {
    const Pago = require('../models/Pago');
    const { armarPlanes } = require('../lib/cobro');
    const [pagos, usuarios] = await Promise.all([
      Pago.find({}).select('userId email plan periodo monto descuentoReferido estado fecha').sort({ fecha: -1 }).limit(5000).lean(),   // solo lo que usa lib/ingresos.js
      User.find({ plan: { $in: ['basico', 'pro', 'agencia'] }, planExpira: { $gt: new Date() } }).select('email plan planPeriodo planExpira').lean(),
    ]);
    res.json(require('../lib/ingresos').resumir({ pagos, usuarios, planes: armarPlanes() }));
  } catch (e) { logger.error('[Admin] ingresos: ' + e.message); res.status(500).json({ error: 'No se pudieron calcular los ingresos' }); }
});

// ─────────────────────────────────────────────────────────────
//  Cobro de suscripciones: diagnóstico y reconciliación con Mercado Pago (solo admin)
// ─────────────────────────────────────────────────────────────
// ¿Está todo bien armado para cobrar? Nunca devuelve el token ni el secreto: solo si existen y qué contesta Mercado Pago con ese token.
router.get('/pagos/diagnostico', async (_req, res) => {
  try {
    const sub = require('./subscription.routes');
    const Pago = require('../models/Pago');
    const token = process.env.MP_PLATFORM_ACCESS_TOKEN || '';
    const hostDe = (u) => { try { return new URL(String(u || '').trim()).host; } catch { return null; } };
    const backendUrl = String(process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');
    const out = {
      configuracion: {
        tokenMercadoPago: !!token,
        tokenDePrueba: /^TEST-/i.test(token),
        secretoWebhook: !!process.env.MP_PLATFORM_WEBHOOK_SECRET,
        firmaEstricta: process.env.MP_WEBHOOK_FIRMA_ESTRICTA === '1',
        backendUrl: { host: hostDe(backendUrl), https: backendUrl.startsWith('https://') && !/localhost|127\.0\.0\.1/.test(backendUrl) },
        frontendUrl: { host: hostDe(process.env.FRONTEND_URL) },
      },
      urlDeAvisos: backendUrl ? `${backendUrl}/api/subscriptions/webhook` : null,
      mercadoPago: { consultado: false },
    };
    if (token) {
      try {
        const yo = await sub.mpRequest('/users/me');
        out.mercadoPago = { consultado: true, conectado: true, cuentaId: yo.id || null, apodo: yo.nickname || null, pais: yo.site_id || null, cuentaDePrueba: /^TEST/i.test(String(yo.nickname || '')) };
      } catch (e) {
        out.mercadoPago = { consultado: true, conectado: false, http: e.status || null, motivo: String((e.mpResponse && (e.mpResponse.message || e.mpResponse.error)) || e.message || 'sin respuesta').slice(0, 160) };
      }
    }
    const [avisos, pagos] = await Promise.all([
      Log.find({ tipo: 'bot_payment', mensaje: /^Aviso de Mercado Pago/ }).sort({ createdAt: -1 }).limit(15).select('createdAt nivel mensaje').lean(),
      Pago.countDocuments({}),
    ]);
    out.ultimosAvisos = (avisos || []).map((a) => ({ cuando: a.createdAt, nivel: a.nivel, mensaje: a.mensaje }));
    out.pagosRegistrados = pagos || 0;
    out.problemas = [];
    if (!token) out.problemas.push('Falta MP_PLATFORM_ACCESS_TOKEN: no se puede crear ningún pago.');
    if (out.configuracion.tokenDePrueba || out.mercadoPago.cuentaDePrueba) out.problemas.push('Las credenciales de Mercado Pago son de PRUEBA, no de producción.');
    if (token && out.mercadoPago.conectado === false) out.problemas.push(`Mercado Pago no aceptó el token (${out.mercadoPago.http || 'sin respuesta'}): ${out.mercadoPago.motivo}`);
    if (!out.configuracion.backendUrl.https) out.problemas.push('BACKEND_URL no es una dirección pública https: Mercado Pago no podría avisar los pagos.');
    if (backendUrl && /onrender\.com/i.test(backendUrl)) out.problemas.push('BACKEND_URL apunta a Render, no a este servidor.');
    res.json(out);
  } catch (err) {
    responderError(res, 'Admin GET /pagos/diagnostico', err);
  }
});

// Busca en Mercado Pago los pagos APROBADOS de los últimos `dias` días y se queda con los que son de una suscripción de Akira
// (external_reference "userId|plan|periodo|descuento"): los demás cobros de la cuenta no se tocan ni se cuentan.
// Pide hasta 3 páginas de 100; si la última viene llena, avisa con `incompleto` (puede haber más pagos de los que se leyeron).
async function buscarPagosSuscripcion(sub, seg, dias) {
  const pagosMp = []; let incompleto = false;
  for (let desde = 0; desde < 300; desde += 100) {
    const r = await sub.mpRequest(`/v1/payments/search?sort=date_created&criteria=desc&range=date_created&begin_date=NOW-${dias}DAYS&end_date=NOW&status=approved&limit=100&offset=${desde}`);
    const lote = Array.isArray(r && r.results) ? r.results : [];
    pagosMp.push(...lote);
    if (lote.length < 100) break;
    if (desde === 200) incompleto = true;
  }
  const nuestros = [];
  for (const p of pagosMp) {
    const ref = sub.parsearExternalReference(p.external_reference);
    if (!seg.userIdValido(ref.userId) || !sub.PLANES[`${ref.planKey}_${ref.periodo}`] || !seg.idPagoValido(p.id)) continue;
    nuestros.push({ p, ref });
  }
  return { pagosMp, nuestros, incompleto };
}

// Tu cuenta de Mercado Pago: saldo y lo facturado con las suscripciones de Akira. Solo lectura, solo admin.
//  · saldo: lo que informa Mercado Pago de la cuenta (total, disponible, a liberar). Si Mercado Pago no deja leerlo con esta credencial, lo dice.
//  · akira: de los pagos aprobados de suscripciones: bruto cobrado, comisiones de Mercado Pago, neto, y cuánto del neto ya se liberó y cuánto falta liberar.
//  · registrado: lo que tiene anotado Akira en sus ingresos, para comparar con lo que cobró Mercado Pago.
const redondear2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
router.get('/pagos/mercadopago', async (req, res) => {
  try {
    const sub = require('./subscription.routes');
    const seg = require('../lib/mp-seguridad');
    const Pago = require('../models/Pago');
    if (!process.env.MP_PLATFORM_ACCESS_TOKEN) return res.status(503).json({ error: 'Falta configurar las credenciales de Mercado Pago en el servidor.' });
    const dias = Math.min(365, Math.max(1, parseInt(req.query.dias, 10) || 90));
    const ahora = Date.now();

    const yo = await sub.mpRequest('/users/me');
    const cuenta = { id: yo.id || null, apodo: yo.nickname || null, pais: yo.site_id || null };

    let saldo;
    if (seg.idPagoValido(yo.id)) {
      try {
        const b = await sub.mpRequest(`/users/${yo.id}/mercadopago_account/balance`);
        const total = Number(b.total_amount); const disponible = Number(b.available_balance); const noDisponible = Number(b.unavailable_balance);
        saldo = Number.isFinite(total) || Number.isFinite(disponible)
          ? { disponible: true, moneda: b.currency_id || 'ARS', total: redondear2(Number.isFinite(total) ? total : disponible + (noDisponible || 0)), paraRetirar: redondear2(disponible), aLiberar: redondear2(noDisponible) }
          : { disponible: false, motivo: 'Mercado Pago no informó el saldo.' };
      } catch (e) {
        saldo = { disponible: false, http: e.status || null, motivo: e.status === 401 || e.status === 403 ? 'Mercado Pago no deja leer el saldo con esta credencial. Mirá el saldo en tu cuenta de Mercado Pago.' : 'Mercado Pago no respondió al pedir el saldo.' };
      }
    } else saldo = { disponible: false, motivo: 'No se pudo identificar la cuenta de Mercado Pago.' };

    const { nuestros, incompleto } = await buscarPagosSuscripcion(sub, seg, dias);
    const akira = { dias, pagos: 0, bruto: 0, comisiones: 0, neto: 0, netoLiberado: 0, netoALiberar: 0, devueltos: 0, primerPago: null, ultimoPago: null, proximaLiberacion: null, incompleto };
    for (const { p } of nuestros) {
      if (Number(p.transaction_amount_refunded) > 0) { akira.devueltos++; continue; }
      const bruto = Number(p.transaction_amount) || 0;
      const netoInformado = Number(p.transaction_details && p.transaction_details.net_received_amount);
      const comisionesInformadas = Array.isArray(p.fee_details) ? p.fee_details.reduce((s, f) => s + (Number(f && f.amount) || 0), 0) : 0;
      const neto = Number.isFinite(netoInformado) && netoInformado > 0 ? netoInformado : Math.max(0, bruto - comisionesInformadas);
      const fecha = p.date_approved || p.date_created || null;
      const libera = p.money_release_date ? new Date(p.money_release_date).getTime() : null;
      akira.pagos++; akira.bruto += bruto; akira.neto += neto; akira.comisiones += Math.max(0, bruto - neto);
      if (libera && libera > ahora) {
        akira.netoALiberar += neto;
        if (!akira.proximaLiberacion || libera < new Date(akira.proximaLiberacion).getTime()) akira.proximaLiberacion = new Date(libera).toISOString();
      } else akira.netoLiberado += neto;
      if (fecha && (!akira.primerPago || new Date(fecha) < new Date(akira.primerPago))) akira.primerPago = fecha;
      if (fecha && (!akira.ultimoPago || new Date(fecha) > new Date(akira.ultimoPago))) akira.ultimoPago = fecha;
    }
    for (const k of ['bruto', 'comisiones', 'neto', 'netoLiberado', 'netoALiberar']) akira[k] = redondear2(akira[k]);

    const registradosDb = await Pago.find({ estado: 'aprobado' }).select('monto').lean();
    const registrado = { pagos: (registradosDb || []).length, monto: redondear2((registradosDb || []).reduce((s, x) => s + (Number(x.monto) || 0), 0)) };

    res.json({ cuenta, saldo, akira, registrado, consultadoEn: new Date(ahora).toISOString() });
  } catch (err) {
    responderError(res, 'Admin GET /pagos/mercadopago', err, { mensaje: 'No se pudo consultar Mercado Pago. Probá de nuevo en un momento.' });
  }
});

// Busca en Mercado Pago los pagos APROBADOS de suscripción de los últimos días y compara con lo registrado: los que Mercado Pago cobró y Akira no
// registró (aviso perdido, servidor caído, webhook mal apuntado) salen como "faltante". Por defecto solo MIRA; con { aplicar: true } activa el plan
// de los faltantes con la misma regla de siempre (monto, un pago activa una sola vez, referidos).
router.post('/pagos/reconciliar', async (req, res) => {
  try {
    const sub = require('./subscription.routes');
    const seg = require('../lib/mp-seguridad');
    const Pago = require('../models/Pago');
    const dias = Math.min(90, Math.max(1, parseInt(req.body && req.body.dias, 10) || 30));
    const aplicar = !!req.body && req.body.aplicar === true;

    const { pagosMp, nuestros, incompleto } = await buscarPagosSuscripcion(sub, seg, dias);
    const registrados = new Set((await Pago.find({ mpPagoId: { $in: nuestros.map((n) => String(n.p.id)) } }).select('mpPagoId').lean()).map((x) => String(x.mpPagoId)));

    const lista = [];
    for (const { p, ref } of nuestros) {
      const item = {
        pagoId: String(p.id), fecha: p.date_approved || p.date_created || null, email: (p.payer && p.payer.email) || null,
        plan: ref.planKey, periodo: ref.periodo, monto: Number(p.transaction_amount) || 0,
        estado: registrados.has(String(p.id)) ? 'registrado' : 'faltante',
      };
      if (item.estado === 'faltante' && aplicar) {
        try {
          const planInfo = sub.PLANES[`${ref.planKey}_${ref.periodo}`];
          const r = await sub.activarPlanYProcesarReferido({ userId: ref.userId, planKey: ref.planKey, periodo: ref.periodo, planInfo, descuentoAplicado: ref.descuentoAplicado, pago: p });
          item.resultado = r.activado ? 'activado' : r.motivo;
          if (!r.activado && r.detalle) item.detalle = String(r.detalle).slice(0, 200);
        } catch (e) { item.resultado = 'error'; item.detalle = String(e.message).slice(0, 200); }
      }
      lista.push(item);
    }
    const faltantes = lista.filter((x) => x.estado === 'faltante');
    if (aplicar) await Log.registrar({ userId: req.user && req.user._id, tipo: 'admin_action', mensaje: `Reconciliación de pagos (${dias} días): ${faltantes.length} faltantes, ${faltantes.filter((x) => x.resultado === 'activado').length} activados` });
    res.json({ dias, aplicar, revisadosEnMercadoPago: pagosMp.length, posiblementeIncompleto: incompleto, deSuscripcion: lista.length, registrados: lista.length - faltantes.length, faltantes: faltantes.length, pagos: lista.slice(0, 100) });
  } catch (err) {
    responderError(res, 'Admin POST /pagos/reconciliar', err, { mensaje: 'No se pudo consultar Mercado Pago. Probá de nuevo en un momento.' });
  }
});

// Tope de filas que se leen para el resumen de descargas (las más nuevas primero). Con ~400 días de historia (los registros se borran solos)
// y la cantidad de descargas actual queda muy lejos; si algún día se pasa, el "histórico" y la "primera descarga" del panel serían de las últimas 50.000.
const TOPE_DESCARGAS = 50000;

// Descargas del instalador (Windows, Mac, Android) y el embudo: registrados → descargaron → instalaron
router.get('/descargas', async (req, res) => {
  try {
    const dias = Math.min(365, Math.max(1, parseInt(req.query.dias, 10) || 30));
    const Descarga = require('../models/Descarga');
    const [lista, usuarios, equipos, conEquipo, registrosPorOrigenRaw] = await Promise.all([
      Descarga.find({}).select('plataforma origen visitante fecha').sort({ fecha: -1 }).limit(TOPE_DESCARGAS).lean(),
      User.countDocuments({}),
      Device.countDocuments({}),
      Device.distinct('userId'),
      User.aggregate([{ $group: { _id: '$origen', total: { $sum: 1 } } }, { $sort: { total: -1 } }]),
    ]);
    const registrosPorOrigen = registrosPorOrigenRaw.map((x) => ({ origen: x._id || 'directo', total: x.total }));
    res.json({ ...require('../lib/descargas').resumir({ descargas: lista, dias, embudo: { usuarios, equipos, usuariosConEquipo: conEquipo.length } }), registrosPorOrigen });
  } catch (e) { logger.error('[Admin] descargas: ' + e.message); res.status(500).json({ error: 'No se pudieron calcular las descargas' }); }
});

router.get('/dashboard', async (req, res) => {
  try {
    const hace24h = new Date(Date.now() - 24*60*60*1000);
    const [
      totalUsuarios,
      activos,
      bloqueados,
      botsActivosDB,
      botsConectadosDB,
      erroresHoy,
      warningsHoy,
      registrosHoy,
      desconexionesHoy,
    ] = await Promise.all([
      User.countDocuments({ rol: 'user' }),
      User.countDocuments({ rol: 'user', status: 'activo' }),
      User.countDocuments({ rol: 'user', status: 'bloqueado' }),
      User.countDocuments({ botActivo: true, status: 'activo' }),
      User.countDocuments({ botActivo: true, botConectado: true, status: 'activo' }),
      Log.countDocuments({ nivel: 'error', createdAt: { $gte: hace24h } }),
      Log.countDocuments({ nivel: 'warn', createdAt: { $gte: hace24h } }),
      User.countDocuments({ createdAt: { $gte: hace24h } }),
      Log.countDocuments({ tipo: 'bot_disconnected', createdAt: { $gte: hace24h } }),
    ]);

    // Con el software de escritorio los bots corren en la PC de cada cliente:
    // "en línea" = equipos que dieron señal (heartbeat) en los últimos 30 min.
    const hace30m = new Date(Date.now() - 30 * 60 * 1000);
    const [equiposEnLinea, equiposRegistrados] = await Promise.all([
      Device.countDocuments({ activo: true, revocado: { $ne: true }, ultimoHeartbeat: { $gte: hace30m } }),
      Device.countDocuments({ activo: true, revocado: { $ne: true } }),
    ]);
    const activeInMemory = equiposEnLinea;
    const discrepancias  = 0;

    res.json({
      stats: {
        totalUsuarios,
        activos,
        bloqueados,
        botsActivos:     equiposEnLinea,
        botsConectadosDB: equiposRegistrados,
        botsActivosDB:   equiposRegistrados,
        discrepancias,
        sinSenal: Math.max(0, equiposRegistrados - equiposEnLinea),
        activeInMemory,
        erroresHoy,
        warningsHoy,
        registrosHoy,
        desconexionesHoy,
      },
    });
  } catch (err) {
    responderError(res, 'Admin GET /dashboard', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/email-prueba — manda el email de novedades SOLO al admin
//  que lo pide (para revisar diseño y comprobar que el SMTP funciona).
// ─────────────────────────────────────────────────────────────
router.post('/email-prueba', async (req, res) => {
  try {
    const { enviarEmail, ultimoErrorEmail } = require('../services/email.service');
    const { CAMPANAS, cabecerasBaja } = require('../services/email.novedades');
    if (!process.env.SMTP_HOST) return res.status(503).json({ ok: false, error: 'SMTP no configurado' });
    const camp = CAMPANAS[req.body?.campana || 'actualizacion-2026-10d'];
    if (!camp) return res.status(400).json({ ok: false, error: 'Campaña desconocida' });
    const ok = await enviarEmail({
      to: req.user.email,
      subject: camp.asunto(),
      html: camp.html({ nombre: (req.user.nombre || 'Admin').split(' ')[0], userId: String(req.user._id), version: process.env.DESKTOP_VERSION || '1.0.0' }),
      headers: cabecerasBaja(String(req.user._id)),
      meta: { tipo: 'prueba', campana: String(req.body?.campana || 'actualizacion-2026-10d'), userId: req.user._id },
    });
    res.status(ok ? 200 : 502).json({ ok, para: req.user.email, error: ok ? undefined : ultimoErrorEmail() });
  } catch (err) {
    responderError(res, 'Admin POST /email-prueba', err, { extra: { ok: false } });
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/email-novedades { confirmar, limite }
//  Envía el email de novedades a los usuarios activos que no se dieron de baja
//  y que aún no lo recibieron. Sin `confirmar: true` solo cuenta (no envía).
//  Se manda de a `limite` (por defecto 5) para no pasar el tiempo máximo de la
//  función: se repite la llamada hasta que "pendientes" sea 0.
// ─────────────────────────────────────────────────────────────
router.post('/email-novedades', async (req, res) => {
  try {
    const { enviarEmail, ultimoErrorEmail } = require('../services/email.service');
    const { CAMPANAS, cabecerasBaja } = require('../services/email.novedades');
    // La campaña hay que pedirla por nombre: nunca se envía una por defecto a todos los usuarios.
    const CAMPAÑA = String(req.body?.campana || '');
    const camp = CAMPANAS[CAMPAÑA];
    if (!camp) return res.status(400).json({ ok: false, error: `Indicá la campaña: ${Object.keys(CAMPANAS).join(', ')}` });
    const filtro = { status: 'activo', novedadesActivas: { $ne: false }, [`novedadesEnviadas.${CAMPAÑA}`]: { $exists: false } };
    const pendientes = await User.countDocuments(filtro);
    if (req.body?.confirmar !== true) return res.json({ ok: true, enviados: 0, pendientes });
    if (!process.env.SMTP_HOST) return res.status(503).json({ ok: false, error: 'SMTP no configurado' });

    const limite = Math.min(Math.max(parseInt(req.body?.limite) || 5, 1), 8);
    const lote = await User.find(filtro).limit(limite).lean();
    let enviados = 0, fallidos = 0, ultimoError;
    for (const u of lote) {
      const ok = await enviarEmail({
        to: u.email,
        subject: camp.asunto(),
        html: camp.html({ nombre: (u.nombre || '').split(' ')[0], userId: u._id, version: process.env.DESKTOP_VERSION || '1.0.0', reactivado: !!u.trialReactivado }),
        headers: cabecerasBaja(u._id),
        meta: { tipo: 'campana', campana: CAMPAÑA, userId: u._id },
      });
      if (ok) { enviados++; await User.updateOne({ _id: u._id }, { $set: { [`novedadesEnviadas.${CAMPAÑA}`]: new Date() } }); }
      else { fallidos++; ultimoError = ultimoErrorEmail(); await User.updateOne({ _id: u._id }, { $set: { [`novedadesEnviadas.${CAMPAÑA}`]: null } }).catch(() => {}); }
    }
    res.json({ ok: true, enviados, fallidos, pendientes: Math.max(0, pendientes - enviados - fallidos), error: ultimoError });
  } catch (err) {
    responderError(res, 'Admin POST /email-novedades', err, { extra: { ok: false } });
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/emails — registro de emails enviados + entrega (panel Admin → Emails)
//  ?campana=&estado=&tipo=&q=&limite=
// ─────────────────────────────────────────────────────────────
router.get('/emails', async (req, res) => {
  try {
    const EmailLog = require('../models/EmailLog');
    const { campana, estado, tipo, q } = req.query;
    const limite = Math.min(Math.max(parseInt(req.query.limite) || 100, 1), 500);
    const filtro = {};
    if (campana) filtro.campana = String(campana);
    if (estado) filtro.estado = String(estado);
    if (tipo) filtro.tipo = String(tipo);
    if (q) filtro.para = new RegExp(String(q).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

    const [filas, porEstado, porCampana] = await Promise.all([
      EmailLog.find(filtro).sort({ enviadoEn: -1 }).limit(limite).lean(),
      EmailLog.aggregate([{ $group: { _id: '$estado', n: { $sum: 1 } } }]),
      EmailLog.aggregate([{ $match: { tipo: { $in: ['campana', 'prueba'] } } }, { $group: { _id: { campana: '$campana', estado: '$estado' }, n: { $sum: 1 }, ultimo: { $max: '$enviadoEn' } } }]),
    ]);
    const cuenta = Object.fromEntries(porEstado.map((x) => [x._id, x.n]));
    const camp = {};
    for (const x of porCampana) {
      const c = (camp[x._id.campana || '(sin campaña)'] ||= { campana: x._id.campana || '(sin campaña)', total: 0, entregado: 0, enviado: 0, rebotado: 0, spam: 0, fallido: 0, ultimo: null });
      c.total += x.n; c[x._id.estado] = (c[x._id.estado] || 0) + x.n;
      if (!c.ultimo || x.ultimo > c.ultimo) c.ultimo = x.ultimo;
    }
    res.json({
      resumen: { total: Object.values(cuenta).reduce((a, b) => a + b, 0), enviado: cuenta.enviado || 0, entregado: cuenta.entregado || 0, rebotado: cuenta.rebotado || 0, spam: cuenta.spam || 0, fallido: cuenta.fallido || 0 },
      campanas: Object.values(camp).sort((a, b) => String(b.ultimo).localeCompare(String(a.ultimo))),
      disponibles: Object.keys(require('../services/email.novedades').CAMPANAS),
      webhookConfigurado: !!process.env.RESEND_WEBHOOK_SECRET,
      filas,
    });
  } catch (err) {
    responderError(res, 'Admin GET /emails', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/emails/reconstruir — arma el registro de campañas viejas a partir
//  de lo que ya se guardó en cada usuario (se sabe que se enviaron, no si se entregaron).
//  Es idempotente: no duplica lo que ya está registrado.
// ─────────────────────────────────────────────────────────────
router.post('/emails/reconstruir', async (req, res) => {
  try {
    const EmailLog = require('../models/EmailLog');
    const { CAMPANAS } = require('../services/email.novedades');
    let creados = 0;
    for (const campana of Object.keys(CAMPANAS)) {
      const usuarios = await User.find({ [`novedadesEnviadas.${campana}`]: { $type: 'date' } }).select('email nombre novedadesEnviadas').lean();
      for (const u of usuarios) {
        const existe = await EmailLog.findOne({ para: String(u.email).toLowerCase(), campana, tipo: 'campana' }).lean();
        if (existe) continue;
        await EmailLog.create({ para: u.email, asunto: CAMPANAS[campana].asunto(), tipo: 'campana', campana, userId: u._id, estado: 'enviado', enviadoEn: u.novedadesEnviadas[campana], reconstruido: true });
        creados++;
      }
    }
    res.json({ ok: true, creados });
  } catch (err) {
    responderError(res, 'Admin POST /emails/reconstruir', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/users — listar usuarios con paginación
// ─────────────────────────────────────────────────────────────
router.get('/users', async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;
    const search = String(req.query.search || '').slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const status = ['activo', 'bloqueado', 'pendiente'].includes(req.query.status) ? req.query.status : undefined;
    const plan   = ['trial', 'basico', 'pro', 'agencia', 'admin'].includes(req.query.plan) ? req.query.plan : undefined;

    const query = { rol: 'user' };
    if (status) query.status = status;
    if (plan)   query.plan   = plan;
    if (req.query.verificacion === 'sin') query.emailVerificado = false;   // cuentas que todavía no confirmaron su email
    if (search) {
      query.$or = [
        { nombre:   { $regex: search, $options: 'i' } },
        { apellido: { $regex: search, $options: 'i' } },
        { email:    { $regex: search, $options: 'i' } },
      ];
    }

    const [users, total] = await Promise.all([
      User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(query),
    ]);

    res.json({ users, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    responderError(res, 'Admin GET /users', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/users/:id — detalle de un usuario
// ─────────────────────────────────────────────────────────────
// Cuentas que se registraron con email y contraseña, que nunca instalaron la app y que todavía no confirmaron su email: las sospechosas.
// Sin `confirmar: true` solo las lista. Con `confirmar: true` les exige verificar el email (cierra sus sesiones; quien sea dueño del email
// escribe el código al volver a entrar, y una cuenta falsa no puede). NO borra ni bloquea nada.
router.post('/cuentas-sospechosas', async (req, res) => {
  try {
    const dias = Math.min(365, Math.max(1, parseInt(req.body?.dias, 10) || 30));
    const desde = new Date(Date.now() - dias * 86400000);
    const conEquipo = await Device.distinct('userId');
    const filtro = { rol: 'user', auth_provider: 'local', plan: 'trial', status: 'activo', esTester: { $ne: true }, emailVerificado: { $ne: false }, createdAt: { $gte: desde }, _id: { $nin: conEquipo } };
    const lista = await User.find(filtro).select('nombre email createdAt loginCount').sort({ createdAt: -1 }).limit(500).lean();
    if (req.body?.confirmar !== true) return res.json({ ok: true, dias, cantidad: lista.length, cuentas: lista.map((u) => ({ _id: u._id, nombre: u.nombre, email: u.email, creada: u.createdAt, ingresos: u.loginCount || 0 })) });
    const ids = lista.map((u) => u._id);
    const r = await User.updateMany({ _id: { $in: ids } }, { emailVerificado: false, $inc: { tokenVersion: 1 } });
    await Log.registrar({ userId: req.user._id, tipo: 'admin_action', nivel: 'warn', mensaje: `Admin exigió verificar el email a ${ids.length} cuenta(s) sospechosas (últimos ${dias} días)` });
    res.json({ ok: true, dias, cantidad: ids.length, modificadas: r.modifiedCount ?? ids.length });
  } catch (err) { logger.error('[Admin] cuentas-sospechosas: ' + err.message); res.status(500).json({ error: 'No se pudo revisar las cuentas' }); }
});

router.post('/users/:id/exigir-verificacion', async (req, res) => {
  try {
    const u = await User.findOne({ _id: req.params.id, rol: 'user', auth_provider: 'local' });
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado o no usa email y contraseña' });
    await User.findByIdAndUpdate(u._id, { emailVerificado: false, $inc: { tokenVersion: 1 } });
    await Log.registrar({ userId: req.user._id, tipo: 'admin_action', nivel: 'warn', mensaje: `Admin exigió verificar el email de ${u.email}` });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'No se pudo cambiar' }); }
});

router.post('/users/:id/verificar-email', async (req, res) => {
  try {
    const u = await User.findByIdAndUpdate(req.params.id, { emailVerificado: true, emailVerificadoEn: new Date(), $unset: { verifCodigoHash: 1, verifExpira: 1, verifEnviadoEn: 1 } }, { new: true });
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    await Log.registrar({ userId: req.user._id, tipo: 'admin_action', mensaje: `Admin marcó como verificado el email de ${u.email}` });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: 'No se pudo cambiar' }); }
});

// Equipos (instalaciones de escritorio) de un usuario, SOLO LECTURA, para diagnosticar quién usa qué versión y por qué canal.
// Se arma campo por campo: nunca se devuelve el deviceId, la huella de la máquina ni ningún otro dato interno del equipo.
router.get('/users/:id/devices', async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(String(req.params.id))) return res.status(400).json({ error: 'Id de usuario inválido' });
    const equipos = await Device.find({ userId: req.params.id })
      .select('nombre version canal activadoEn ultimoHeartbeat estadoBot revocado ultimoErrorLicencia')
      .sort({ ultimoHeartbeat: -1 }).limit(50).lean();
    res.json({
      devices: equipos.map((d) => ({
        id: String(d._id),
        nombre: d.nombre || '',
        version: d.version || '',
        canal: d.canal || null,
        activadoEn: d.activadoEn || null,
        ultimoHeartbeat: d.ultimoHeartbeat || null,
        estadoBot: d.estadoBot || null,
        revocado: d.revocado === true,
        ultimoErrorLicencia: d.ultimoErrorLicencia
          ? { motivo: d.ultimoErrorLicencia.motivo, status: d.ultimoErrorLicencia.status ?? null, en: d.ultimoErrorLicencia.en || null, recibidoEn: d.ultimoErrorLicencia.recibidoEn || null }
          : null,
      })),
    });
  } catch (err) {
    responderError(res, 'Admin GET /users/:id/devices', err);
  }
});

router.get('/users/:id', async (req, res) => {
  try {
    const user = await User.findById(req.params.id).lean();
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    const logs = await Log.find({ userId: req.params.id })
      .sort({ createdAt: -1 }).limit(30).lean();

    res.json({ user, logs });
  } catch (err) {
    responderError(res, 'Admin GET /users/:id', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  PUT /api/admin/users/:id — editar usuario
// ─────────────────────────────────────────────────────────────
router.put('/users/:id', [
  body('nombre').optional().trim().notEmpty(),
  body('apellido').optional().trim(),
  body('email').optional().isEmail().normalizeEmail(),
  body('plan').optional().isIn(['trial','basico','pro','agencia','admin']),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const allowed = ['nombre','apellido','email','celular','pais','plan','planPeriodo','planExpira'];
    const updates = {};
    for (const k of allowed) {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    }

    const user = await User.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      mensaje: `Admin editó usuario ${req.params.id}`,
      detalle: updates,
    });

    res.json({ user: user.toJSON() });
  } catch (err) {
    responderError(res, 'Admin PUT /users/:id', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/users/:id/activar-plan — activar/cambiar plan manualmente
// ─────────────────────────────────────────────────────────────
router.post('/users/:id/activar-plan', [
  body('plan').isIn(['trial','basico','pro','agencia','admin']).withMessage('Plan inválido'),
  body('meses').optional().isInt({ min: 1, max: 24 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const { plan, meses = 1, periodo = 'mensual' } = req.body;

    const expira = new Date();
    if (plan === 'trial') {
      expira.setDate(expira.getDate() + (meses * 30));
    } else {
      expira.setMonth(expira.getMonth() + parseInt(meses));
    }

    const updates = {
      plan,
      planPeriodo: plan === 'trial' ? null : periodo,
      status: 'activo',
    };
    if (plan === 'trial') {
      updates.trialExpira = expira;
      // Prueba por uso (lib/prueba.js): un trial dado a mano vuelve con los 7 días de uso completos; `expira` queda como tope de calendario.
      Object.assign(updates, { trialModeloUso: true, trialDiasUso: 0, trialUltimoDiaUso: '' });
    } else {
      updates.planExpira = expira;
    }

    const user = await User.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      nivel: 'info',
      mensaje: `Admin activó plan ${plan} (${meses} mes/es) para ${user.email} — expira ${expira.toLocaleDateString('es-AR')}`,
    });

    logger.info(`[Admin] ✅ Plan ${plan} activado para ${user.email} por admin ${req.user.email} — expira ${expira.toLocaleDateString('es-AR')}`);

    // Notificar al usuario por Socket.io si está conectado
    if (global.io) {
      global.io.to(`user:${req.params.id}`).emit('suscripcion:activada', {
        plan, planBase: plan, expira,
        mensaje: `¡Plan ${plan} activado!`,
      });
    }

    res.json({ ok: true, user: user.toJSON(), expira });
  } catch (err) {
    responderError(res, 'Admin POST /users/:id/activar-plan', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/users/:id/block — 🚨 BOTÓN DE PÁNICO
// ─────────────────────────────────────────────────────────────
router.post('/users/:id/block', [
  body('motivo').optional().trim(),
], async (req, res) => {
  try {
    const motivo = req.body.motivo || 'Bloqueado por administrador';
    if (String(req.params.id) === String(req.user._id)) return res.status(400).json({ ok: false, error: 'No podés bloquear tu propia cuenta.' });
    const result = await botManager.panicStop(req.params.id, motivo);
    if (!result.ok) return res.status(400).json({ ...result, error: result.msg });

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      nivel: 'critical',
      mensaje: `Admin bloqueó usuario ${req.params.id}: ${motivo}`,
    });

    logger.warn(`[Admin] 🚨 Usuario ${req.params.id} bloqueado por ${req.user.email}: ${motivo}`);
    res.json(result);
  } catch (err) {
    responderError(res, 'Admin POST /users/:id/block', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/users/:id/unblock — desbloquear usuario
// ─────────────────────────────────────────────────────────────
router.post('/users/:id/unblock', async (req, res) => {
  try {
    await botManager.desbloquear(req.params.id);

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      mensaje: `Admin desbloqueó usuario ${req.params.id}`,
    });

    res.json({ ok: true });
  } catch (err) {
    responderError(res, 'Admin POST /users/:id/unblock', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/users/:id/password — cambiar contraseña
// ─────────────────────────────────────────────────────────────
router.post('/users/:id/password', [
  body('nuevaPassword').isLength({ min: 8 }).withMessage('Mínimo 8 caracteres'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    user.password = req.body.nuevaPassword;
    await user.save();
    // Igual que el cambio de contraseña normal (auth.routes.js): se cierran todas las sesiones abiertas de esa cuenta.
    await User.findByIdAndUpdate(user._id, { $inc: { tokenVersion: 1 } });

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      nivel: 'warn',
      mensaje: `Admin cambió contraseña de usuario ${req.params.id}`,
    });

    res.json({ ok: true });
  } catch (err) {
    responderError(res, 'Admin POST /users/:id/password', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/bots/healthcheck — forzar healthcheck global
//  IMPORTANTE: debe ir ANTES de /bots/:id/* para que Express no confunda "healthcheck" con un :id
// ─────────────────────────────────────────────────────────────
router.post('/bots/healthcheck', async (req, res) => {
  try {
    await botManager.ejecutarHealthcheck();
    await Log.registrar({ userId: req.user._id, tipo: 'bot_healthcheck', nivel: 'info', mensaje: `Admin forzó healthcheck global de bots` });
    res.json({ ok: true, ts: new Date().toISOString() });
  } catch (err) {
    responderError(res, 'Admin POST /bots/healthcheck', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/bots/:id/stop — detener bot específico
// ─────────────────────────────────────────────────────────────
router.post('/bots/:id/stop', async (req, res) => {
  try {
    const result = await botManager.stopBot(req.params.id);
    await Log.registrar({ userId: req.params.id, tipo: 'bot_stop', nivel: 'warn', mensaje: `Admin detuvo bot manualmente (admin: ${req.user.email})` });
    await Log.registrar({ userId: req.user._id, tipo: 'admin_action', mensaje: `Admin detuvo bot de ${req.params.id}` });
    res.json(result);
  } catch (err) {
    responderError(res, 'Admin POST /bots/:id/stop', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/bots/:id/restart — reiniciar bot específico
// ─────────────────────────────────────────────────────────────
router.post('/bots/:id/restart', async (req, res) => {
  try {
    const uid = req.params.id;
    // Detener primero (si está corriendo)
    await botManager.stopBot(uid).catch(() => {});
    // Pequeño delay para que Baileys cierre el socket limpiamente
    await new Promise(r => setTimeout(r, 2000));
    const result = await botManager.startBot(uid, 0);
    await Log.registrar({ userId: uid, tipo: 'bot_autostart', nivel: 'info', mensaje: `Admin reinició bot manualmente (admin: ${req.user.email})` });
    await Log.registrar({ userId: req.user._id, tipo: 'admin_action', mensaje: `Admin reinició bot de ${uid}` });
    res.json(result);
  } catch (err) {
    responderError(res, 'Admin POST /bots/:id/restart', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/users/:id/promote — promover a admin
// ─────────────────────────────────────────────────────────────
router.post('/users/:id/promote', async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { rol: 'admin', plan: 'admin', status: 'activo', bloqueadoPor: null },
      { new: true }
    );
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      nivel: 'warn',
      mensaje: `Admin promovió a ${req.params.id} (${user.email}) a rol admin`,
    });

    res.json({ ok: true, user: user.toJSON() });
  } catch (err) {
    responderError(res, 'Admin POST /users/:id/promote', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/promote-self — promover tu propio usuario a admin
//  Solo disponible en development para setup inicial
// ─────────────────────────────────────────────────────────────
router.post('/promote-self', async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Not found' });
  }
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { rol: 'admin', plan: 'admin', status: 'activo' },
      { new: true }
    );
    res.json({ ok: true, msg: `Promovido a admin: ${user.email}`, user: user.toJSON() });
  } catch (err) {
    responderError(res, 'Admin POST /promote-self', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/users/:id/tester — toggle modo tester
// ─────────────────────────────────────────────────────────────
router.post('/users/:id/tester', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    user.esTester = !user.esTester;
    await user.save();

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      nivel: 'info',
      mensaje: `Admin ${user.esTester ? 'activó' : 'desactivó'} modo tester para ${user.email}`,
    });

    logger.info(`[Admin] Tester ${user.esTester ? 'ON' : 'OFF'} para ${user.email} por ${req.user.email}`);

    // Notificar al usuario si está conectado
    if (global.io && user.esTester) {
      global.io.to(`user:${req.params.id}`).emit('suscripcion:activada', {
        plan: 'tester', planBase: 'tester',
        mensaje: '¡Acceso tester activado por el administrador!',
      });
    }

    res.json({ ok: true, esTester: user.esTester });
  } catch (err) {
    responderError(res, 'Admin POST /users/:id/tester', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/referidos — listar todos los referidos
// ─────────────────────────────────────────────────────────────
router.get('/referidos', async (req, res) => {
  try {
    const referidos = await Referido.find()
      .populate('referente', 'nombre email creditoReferidos cuentaCobro')
      .populate('referido',  'nombre email plan planExpira esTester')
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean();

    const totalPendiente = referidos
      .filter(r => !r.comisionPagada && r.estado !== 'pendiente')
      .reduce((a, r) => a + (r.comisionPendiente || 0), 0);

    // Una fila por referente: su alias/CVU, cuántos pagaron (y cuántos siguen con suscripción paga) y cuánto se le debe
    res.json({ referidos, total: referidos.length, totalPendiente, referentes: R.agruparPorReferente(referidos) });
  } catch (err) {
    responderError(res, 'Admin GET /referidos', err);
  }
});

// Marca como pagadas las comisiones indicadas y deja asentado a qué cuenta se transfirió
async function marcarPagadas(filtro, adminId, cuenta) {
  const filas = await Referido.find({ ...filtro, comisionPagada: false, estado: 'activo' });
  let monto = 0;
  for (const ref of filas) {
    // Atómico: si dos clics llegan juntos, solo uno la marca (y solo uno descuenta el crédito)
    const r = await Referido.updateOne({ _id: ref._id, comisionPagada: false }, { comisionPagada: true, estado: 'pagado', pagadoEn: new Date(), pagadoA: cuenta || '' });
    if (!r.modifiedCount) continue;
    await User.findByIdAndUpdate(ref.referente, { $inc: { creditoReferidos: -(ref.comisionPendiente || 0) } });
    monto += ref.comisionPendiente || 0;
  }
  return { cantidad: filas.length, monto };
}

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/referidos/referente/:id/pagar — marca como pagado TODO lo que se le debe a un referente
//  (el admin ya hizo la transferencia al alias/CVU que figura en pantalla)
// ─────────────────────────────────────────────────────────────
router.post('/referidos/referente/:id/pagar', async (req, res) => {
  try {
    const u = await User.findById(req.params.id).select('email cuentaCobro');
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    const r = await marcarPagadas({ referente: u._id }, req.user._id, u.cuentaCobro && u.cuentaCobro.valor);
    if (!r.cantidad) return res.status(400).json({ error: 'No hay comisiones pendientes para este usuario' });
    await Log.registrar({ userId: req.user._id, tipo: 'admin_action', nivel: 'info', mensaje: `Admin marcó como pagadas ${r.cantidad} comisiones de referidos de ${u.email} ($${r.monto})` });
    res.json({ ok: true, ...r });
  } catch (err) {
    responderError(res, 'Admin POST /referidos/referente/:id/pagar', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  POST /api/admin/referidos/:id/pagar — marcar comisión como pagada
// ─────────────────────────────────────────────────────────────
router.post('/referidos/:id/pagar', async (req, res) => {
  try {
    const ref = await Referido.findById(req.params.id);
    if (!ref) return res.status(404).json({ error: 'Referido no encontrado' });
    if (ref.comisionPagada) return res.status(400).json({ error: 'La comisión ya fue pagada' });

    // Solo se paga lo que ya cobró el afiliado: el referido tiene que haber pagado su suscripción
    if (ref.estado !== 'activo') return res.status(400).json({ error: 'Todavía no se puede pagar: el referido no pagó su suscripción' });

    const dueno = await User.findById(ref.referente).select('cuentaCobro');
    const r = await marcarPagadas({ _id: ref._id }, req.user._id, dueno && dueno.cuentaCobro && dueno.cuentaCobro.valor);
    if (!r.cantidad) return res.status(400).json({ error: 'La comisión ya fue pagada' });

    await Log.registrar({
      userId: req.user._id,
      tipo: 'admin_action',
      nivel: 'info',
      mensaje: `Admin marcó comisión de referido ${req.params.id} como pagada ($${ref.comisionPendiente})`,
    });

    res.json({ ok: true });
  } catch (err) {
    responderError(res, 'Admin POST /referidos/:id/pagar', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/users/:id/bot-diagnostic — diagnóstico completo del bot de un usuario
// ─────────────────────────────────────────────────────────────
router.get('/users/:id/bot-diagnostic', async (req, res) => {
  try {
    const uid = req.params.id;

    const WAAuth     = require('../models/WAAuth');
    const BotCliente = require('../models/BotCliente');
    const Config     = require('../models/Config');

    const [
      waAuthDocs,
      clientesTotal,
      clientesSilenciados,
      configDoc,
      ultimosLogs,
      user,
    ] = await Promise.all([
      WAAuth.find({ _id: { $regex: `^${escaparRegex(uid, 60)}:` } }).select('_id').lean(),
      BotCliente.countDocuments({ userId: uid }),
      BotCliente.countDocuments({ userId: uid, silenciado: true }),
      Config.findOne({ userId: uid }).select('keyGroq miNombre negocio').lean(),
      Log.find({ userId: uid }).sort({ createdAt: -1 }).limit(15).lean(),
      User.findById(uid).select('nombre email botActivo botConectado plan status esTester').lean(),
    ]);

    const keysEnRAM = botManager.getActiveUserIds();
    const enRAM     = keysEnRAM.some(k => k.split(':')[0] === uid);
    const qrData    = botManager.getQRPendiente(uid);

    const tieneWAAuth  = waAuthDocs.length > 0;
    const tieneConfig  = !!configDoc;
    const tieneGroq    = !!(configDoc?.keyGroq?.encrypted);
    const esperandoQR  = !!qrData;

    // Determinar causa probable de fallo
    let causaProbable = null;
    if (esperandoQR)           causaProbable = '⚡ QR listo — el usuario debe escanearlo desde su panel ahora (expira en 60s)';
    else if (!tieneWAAuth)     causaProbable = 'Sin sesión WhatsApp — necesita iniciar el bot y escanear el QR desde su panel';
    else if (!tieneGroq)       causaProbable = 'Sin clave Groq — el bot no puede responder con IA';
    else if (!enRAM && user?.botActivo) causaProbable = 'Bot caído — no está en memoria RAM (usá Reiniciar)';
    else if (clientesSilenciados > 0) causaProbable = `${clientesSilenciados} cliente(s) silenciado(s) — bot no les responde`;

    res.json({
      user,
      enRAM,
      tieneWAAuth,
      waAuthDocCount: waAuthDocs.length,
      tieneConfig,
      tieneGroq,
      clientesTotal,
      clientesSilenciados,
      causaProbable,
      esperandoQR,
      qr: qrData?.qr || null, // QR base64 si está pendiente (el admin puede mostrárselo al usuario)
      ultimosLogs,
    });
  } catch (err) {
    responderError(res, 'Admin GET /users/:id/bot-diagnostic', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/logs — logs globales del sistema
// ─────────────────────────────────────────────────────────────
router.get('/logs', async (req, res) => {
  try {
    const page    = Math.max(1, parseInt(req.query.page) || 1);
    const limit   = Math.min(200, parseInt(req.query.limit) || 50);
    const nivel   = req.query.nivel;   // error|warn|info|critical
    const tipo    = req.query.tipo;    // bot_start|bot_disconnected|etc
    const userId  = req.query.userId;
    const desde   = req.query.desde;   // ISO date — filtrar desde esta fecha
    const buscar  = req.query.buscar;  // búsqueda libre en mensaje

    const query = {};
    if (nivel)  query.nivel  = nivel;
    if (tipo)   query.tipo   = tipo;
    if (userId) query.userId = userId;
    if (desde)  query.createdAt = { $gte: new Date(desde) };
    if (buscar) query.mensaje = { $regex: escaparRegex(buscar), $options: 'i' };   // texto escrito por el admin: se busca tal cual, sin símbolos de regex

    const [logs, total] = await Promise.all([
      Log.find(query)
        .populate('userId', 'nombre email')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Log.countDocuments(query),
    ]);

    res.json({ logs, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    responderError(res, 'Admin GET /logs', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  GET /api/admin/bots/active — estado completo de todos los bots
//  Cruza DB (botActivo=true) con RAM (instancias activas) para detectar discrepancias
// ─────────────────────────────────────────────────────────────
router.get('/bots/active', async (req, res) => {
  try {
    // IDs activos en RAM (instancias corriendo ahora mismo)
    const keysEnRAM = botManager.getActiveUserIds(); // formato "userId:slot"
    const idsEnRAM  = new Set(keysEnRAM.map(k => k.split(':')[0]));

    // Usuarios con botActivo=true en DB
    const usersDB = await User.find({ botActivo: true, status: 'activo' })
      .select('nombre email botActivo botConectado plan planExpira esTester createdAt')
      .lean();

    // Usuarios en RAM pero sin botActivo en DB (edge case)
    const idsEnDBSet = new Set(usersDB.map(u => u._id.toString()));
    const enRAMnoEnDB = [...idsEnRAM].filter(id => !idsEnDBSet.has(id));

    // Construir lista enriquecida
    const bots = usersDB.map(u => {
      const uid         = u._id.toString();
      const enRAM       = idsEnRAM.has(uid);
      const discrepancia = u.botActivo && !enRAM; // DB dice activo pero no está en RAM
      return {
        ...u,
        enRAM,
        discrepancia,
        estado: enRAM ? (u.botConectado ? 'conectado' : 'iniciando') : 'caido',
      };
    });

    // Agregar los raros que están en RAM pero no en DB
    for (const uid of enRAMnoEnDB) {
      bots.push({ _id: uid, nombre: '(sin datos)', email: uid, enRAM: true, discrepancia: false, estado: 'conectado', botActivo: true, botConectado: true });
    }

    const caidos       = bots.filter(b => b.discrepancia).length;
    const conectados   = bots.filter(b => b.estado === 'conectado').length;
    const iniciando    = bots.filter(b => b.estado === 'iniciando').length;

    res.json({ count: bots.length, conectados, iniciando, caidos, bots });
  } catch (err) {
    responderError(res, 'Admin GET /bots/active', err);
  }
});

// ─────────────────────────────────────────────────────────────
//  Prueba gratis por uso (ver lib/prueba.js y services/prueba-admin.service.js)
//  GET  /api/admin/prueba/resumen            → cuántas pruebas hay de cada tipo (sin datos personales)
//  POST /api/admin/prueba/migrar { confirmar } → sin confirmar solo cuenta; con confirmar pasa las pruebas al modelo por uso
//                                                y le devuelve la prueba a quien se le venció sin haber usado el programa
// ─────────────────────────────────────────────────────────────
router.get('/prueba/resumen', async (_req, res) => {
  try { res.json({ ok: true, ...(await require('../services/prueba-admin.service').resumen({ User, Device })) }); }
  catch (e) { logger.error('[Admin] prueba/resumen: ' + e.message); res.status(500).json({ ok: false, error: 'No se pudo calcular' }); }
});
router.post('/prueba/migrar', async (req, res) => {
  try {
    const r = await require('../services/prueba-admin.service').migrar({ User, Device, confirmar: req.body?.confirmar === true });
    if (r.aplicado) await Log.registrar({ userId: req.user._id, tipo: 'admin_action', mensaje: `Prueba por uso: ${r.vigentesMigrados} migradas, ${r.reactivados} reactivadas` }).catch(() => {});
    res.json({ ok: true, ...r });
  } catch (e) { logger.error('[Admin] prueba/migrar: ' + e.message); res.status(500).json({ ok: false, error: 'No se pudo migrar' }); }
});

module.exports = router;
