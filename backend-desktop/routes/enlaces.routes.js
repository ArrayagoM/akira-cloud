// routes/enlaces.routes.js
// "Compartir con otra app" (CAM-027). El dueño de la cuenta de Akira le da a otra aplicación (ej. la del lavadero) permiso de SOLO LECTURA sobre
// la parte contable que su PC ya sube (caja del mes y deudores). Flujo:
//   1. El dueño, con su sesión, pide un código de vínculo (POST /codigo): corto, de un solo uso, vence a los 10 minutos.
//   2. La otra app lo canjea (POST /canjear, sin sesión) y recibe una llave de acceso larga. Solo se guarda la huella de las dos cosas.
//   3. Con la llave, la otra app lee los datos (GET /datos?tipo=caja|deudores). Nunca recibe más que el alcance del vínculo.
//   4. El dueño (DELETE /:id) o la otra app (DELETE /yo) lo revocan cuando quieran.
// Los datos viajan igual que al celular: ya están validados y cifrados en reposo (lib/datos-negocio.js); acá se descifran y se recortan.
'use strict';

const router = require('express').Router();
const mongoose = require('mongoose');
const EnlaceApp = require('../models/EnlaceApp');
const { requireAuth } = require('../middleware/auth');
const E = require('../lib/enlaces');
const { consumir, mensajeEspera } = require('../lib/limite');
const logger = require('../config/logger');

const MAX_VINCULOS_ACTIVOS = 5;
const publico = (e) => ({ id: String(e._id), alcance: e.alcance, etiqueta: (E.ALCANCES[e.alcance] || {}).etiqueta || e.alcance, estado: e.estado, app: e.app || '', vinculadoEn: e.vinculadoEn || null, ultimoUso: e.ultimoUso || null, creadoEn: e.createdAt || null });
const limpiarNombre = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const esId = (v) => mongoose.Types.ObjectId.isValid(String(v)) && /^[a-f0-9]{24}$/i.test(String(v));
const demasiado = (res, r) => { res.set('Retry-After', String(r.reintentarEnSeg)); return res.status(429).json({ error: mensajeEspera(r.reintentarEnSeg) }); };

// ─────────────────────────── lado del dueño de la cuenta (con su sesión) ───────────────────────────

// GET /api/enlaces → sus vínculos (los revocados no se listan)
router.get('/', requireAuth, async (req, res) => {
  try {
    const lista = await EnlaceApp.find({ userId: req.user._id, estado: { $ne: 'revocado' } }).sort({ createdAt: -1 }).limit(20);
    res.set('Cache-Control', 'no-store');
    res.json({ vinculos: lista.map(publico), alcances: Object.entries(E.ALCANCES).map(([clave, a]) => ({ clave, etiqueta: a.etiqueta })) });
  } catch (e) { logger.error('[Enlaces] listar: ' + e.message); res.status(500).json({ error: 'No se pudieron leer los vínculos' }); }
});

// POST /api/enlaces/codigo { alcance } → { codigo, venceEn }. El código se muestra UNA vez: en la base queda solo su huella.
router.post('/codigo', requireAuth, async (req, res) => {
  try {
    const alcance = req.body && req.body.alcance !== undefined ? req.body.alcance : 'contable';
    if (!E.alcanceValido(alcance)) return res.status(400).json({ error: 'Alcance inválido' });
    const lim = await consumir(`enl:cod:${req.user._id}`, { max: 10, ventanaMs: 3600e3 });
    if (!lim.ok) return demasiado(res, lim);
    const activos = await EnlaceApp.countDocuments({ userId: req.user._id, estado: 'activo' });
    if (activos >= MAX_VINCULOS_ACTIVOS) return res.status(409).json({ error: `Ya tenés ${MAX_VINCULOS_ACTIVOS} vínculos activos. Quitá alguno para crear otro.` });
    await EnlaceApp.deleteMany({ userId: req.user._id, estado: 'pendiente' }); // un código nuevo reemplaza a los anteriores sin usar
    const codigo = E.generarCodigo();
    const expira = new Date(Date.now() + E.VENCE_CODIGO_MS);
    const e = await EnlaceApp.create({ userId: req.user._id, alcance, estado: 'pendiente', codigoHash: E.huella(codigo), expira });
    logger.info(`[Enlaces] código de vínculo creado (alcance ${alcance})`);
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ id: String(e._id), codigo, venceEn: expira.toISOString(), alcance });
  } catch (e) { logger.error('[Enlaces] codigo: ' + e.message); res.status(500).json({ error: 'No se pudo crear el código' }); }
});

// DELETE /api/enlaces/:id → revoca un vínculo (o cancela un código sin usar). La otra app deja de poder leer en el acto.
router.delete('/:id([a-f0-9]{24})', requireAuth, async (req, res) => {
  try {
    if (!esId(req.params.id)) return res.status(400).json({ error: 'Vínculo inválido' });
    const e = await EnlaceApp.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id, estado: { $ne: 'revocado' } },
      { $set: { estado: 'revocado', llaveHash: '', codigoHash: '', revocadoEn: new Date() }, $unset: { expira: 1 } },
      { new: true },
    );
    if (!e) return res.status(404).json({ error: 'No encontramos ese vínculo' });
    logger.info('[Enlaces] vínculo revocado por el dueño de la cuenta');
    res.json({ ok: true });
  } catch (e) { logger.error('[Enlaces] revocar: ' + e.message); res.status(500).json({ error: 'No se pudo quitar el vínculo' }); }
});

// ─────────────────────────── lado de la otra app (sin sesión de Akira) ───────────────────────────

// POST /api/enlaces/canjear { codigo, app } → { llave, alcance, tipos, cuenta }. Sin sesión; con tope por IP. Un código sirve una sola vez.
router.post('/canjear', async (req, res) => {
  try {
    const lim = await consumir(`enl:canje:ip:${req.ip}`, { max: 15, ventanaMs: 10 * 60e3 });
    if (!lim.ok) return demasiado(res, lim);
    const codigo = E.normalizarCodigo(req.body && req.body.codigo);
    if (!codigo) return res.status(400).json({ error: 'Código inválido o vencido' });
    const llave = E.generarLlave();
    const e = await EnlaceApp.findOneAndUpdate(
      { codigoHash: E.huella(codigo), estado: 'pendiente', expira: { $gt: new Date() } }, // atómico: dos canjes a la vez no usan el mismo código
      { $set: { estado: 'activo', llaveHash: E.huella(llave), codigoHash: '', app: limpiarNombre(req.body && req.body.app), vinculadoEn: new Date() }, $unset: { expira: 1 } },
      { new: true },
    );
    if (!e) return res.status(400).json({ error: 'Código inválido o vencido' });
    const User = require('../models/User');
    const u = await User.findById(e.userId).select('nombre');
    logger.info(`[Enlaces] vínculo activado (alcance ${e.alcance})`);
    res.set('Cache-Control', 'no-store');
    res.json({ llave, alcance: e.alcance, tipos: E.tiposPermitidos(e.alcance), cuenta: { nombre: (u && u.nombre) || '' }, enlaceId: String(e._id) });
  } catch (err) { logger.error('[Enlaces] canjear: ' + err.message); res.status(500).json({ error: 'No se pudo completar el vínculo' }); }
});

// Autenticación por llave de vínculo (no es la sesión del usuario: solo sirve para leer lo que el alcance permite).
async function requireEnlace(req, res, next) {
  try {
    const llave = E.llaveDeCabecera(req.headers.authorization);
    if (!llave) return res.status(401).json({ error: 'Llave de vínculo inválida' });
    const e = await EnlaceApp.findOne({ llaveHash: E.huella(llave), estado: 'activo' });
    if (!e) return res.status(401).json({ error: 'El vínculo ya no está activo' });
    const lim = await consumir(`enl:uso:${e._id}`, { max: 300, ventanaMs: 3600e3 });
    if (!lim.ok) return demasiado(res, lim);
    const User = require('../models/User');
    const u = await User.findById(e.userId).select('status');
    if (!u || u.status === 'bloqueado') return res.status(403).json({ error: 'La cuenta de Akira no está disponible' });
    if (!e.ultimoUso || Date.now() - new Date(e.ultimoUso).getTime() > 60e3) { e.ultimoUso = new Date(); e.save().catch(() => {}); }
    req.enlace = e;
    next();
  } catch (err) { logger.error('[Enlaces] llave: ' + err.message); res.status(500).json({ error: 'No se pudo comprobar el vínculo' }); }
}

// GET /api/enlaces/estado → el vínculo está vivo y qué comparte
router.get('/estado', requireEnlace, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, alcance: req.enlace.alcance, tipos: E.tiposPermitidos(req.enlace.alcance), vinculadoEn: req.enlace.vinculadoEn });
});

// GET /api/enlaces/datos?tipo=caja|deudores → lo que cada PC de la cuenta subió, recortado al alcance
router.get('/datos', requireEnlace, async (req, res) => {
  try {
    const tipo = String(req.query.tipo || '');
    if (!E.tiposPermitidos(req.enlace.alcance).includes(tipo)) return res.status(400).json({ error: 'Tipo de dato inválido para este vínculo' });
    const Device = require('../models/Device');
    const DatosNegocio = require('../models/DatosNegocio');
    const { decrypt } = require('../services/crypto.service');
    const userId = req.enlace.userId;
    const pcs = await Device.find({ userId, activo: true, revocado: false });
    const docs = await DatosNegocio.find({ userId, tipo: E.FUENTE[tipo] }).select('+cifrado');
    const salida = [];
    for (const pc of pcs) {
      const d = docs.find((x) => x.deviceId === pc.deviceId); if (!d) continue;
      let datos = null; try { datos = JSON.parse(decrypt(d.cifrado)); } catch { datos = null; }
      const recorte = E.recortar(tipo, datos);
      if (recorte) salida.push({ pcId: E.huella(pc.deviceId).slice(0, 12), nombre: pc.nombre || 'Mi PC', actualizadoEn: new Date(d.actualizadoEn).toISOString(), datos: recorte });
    }
    res.set('Cache-Control', 'no-store');
    res.json({ tipo, pcs: salida, ahora: new Date().toISOString() });
  } catch (e) { logger.error('[Enlaces] datos: ' + e.message); res.status(500).json({ error: 'No se pudieron leer los datos' }); }
});

// DELETE /api/enlaces/yo → la otra app se desvincula sola
router.delete('/yo', requireEnlace, async (req, res) => {
  try {
    await EnlaceApp.updateOne({ _id: req.enlace._id }, { $set: { estado: 'revocado', llaveHash: '', codigoHash: '', revocadoEn: new Date() }, $unset: { expira: 1 } });
    logger.info('[Enlaces] vínculo revocado por la otra app');
    res.json({ ok: true });
  } catch (e) { logger.error('[Enlaces] desvincular: ' + e.message); res.status(500).json({ error: 'No se pudo quitar el vínculo' }); }
});

module.exports = router;
