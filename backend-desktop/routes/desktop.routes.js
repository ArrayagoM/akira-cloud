// routes/desktop.routes.js
// Datos públicos del instalador vigente de la app de escritorio. La web
// (panel y página /descargar) lo consulta para mostrar el botón de descarga;
// cambiar de versión o de lugar de alojamiento es cambiar variables de
// entorno en Vercel, sin tocar código ni volver a publicar la web.
'use strict';

const router = require('express').Router();
const logger = require('../config/logger');
const descargas = require('../lib/descargas');
const { versionesDeEntorno } = require('../lib/version-app');
const S = require('../lib/seguridad-cuentas');
const { consumir, mensajeEspera } = require('../lib/limite');
const { enviarEnlaceDescarga } = require('../services/email.service');

// Anota la descarga para el contador del panel de administración. Nunca demora ni rompe la descarga: si algo falla, se descarga igual.
// (En Vercel hay que esperar el guardado antes de responder, por eso lleva un tope de tiempo corto.)
async function contar(req, plataforma) {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) return;
    const ua = req.headers['user-agent'];
    if (descargas.esRobot(ua, req.method)) return;
    const Descarga = require('../models/Descarga');
    const visitante = descargas.huella(req.ip, ua, process.env.JWT_SECRET);
    const guardar = (async () => {
      const reciente = await Descarga.exists({ visitante, plataforma, fecha: { $gt: new Date(Date.now() - descargas.VENTANA_REPETIDO_MS) } });
      if (!reciente) await Descarga.create({ plataforma, origen: descargas.limpiarOrigen(req.query.r), visitante });
    })();
    await Promise.race([guardar, new Promise((r) => setTimeout(r, 1500))]);
  } catch (e) { logger.warn('[Descargas] no se pudo contar: ' + e.message); }
}

const urlInstalador = () => {
  const u = (process.env.DESKTOP_DOWNLOAD_URL || '').trim();
  return /^https:\/\//i.test(u) ? u : null;
};

// Versión de prueba para Mac (sin firma de Apple). Dos archivos según el chip de la Mac.
const urlMac = (arch) => {
  const u = (process.env[arch === 'x64' ? 'DESKTOP_MAC_X64_URL' : 'DESKTOP_MAC_ARM64_URL'] || '').trim();
  return /^https:\/\//i.test(u) ? u : null;
};

// App nativa de Android (.apk), versión de prueba.
const urlAndroid = () => {
  const u = (process.env.DESKTOP_ANDROID_URL || '').trim();
  return /^https:\/\//i.test(u) ? u : null;
};

router.get('/latest', async (_req, res) => {
  const base = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  // El .apk de Android: si el armado de GitHub dejó una versión (release "android-actual"), esa es la que se ofrece, sin tocar variables de entorno.
  const apk = await require('../lib/android-ultima').ultimaAndroid().catch(() => null);
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    disponible: !!urlInstalador(),
    version: (process.env.DESKTOP_VERSION || '').trim() || null,
    // El enlace público es de nuestro dominio (estable y de confianza); desde
    // acá se redirige al archivo, que puede cambiar de lugar sin avisar a nadie.
    url: urlInstalador() ? `${base}/api/desktop/download` : null,
    sizeMB: parseInt(process.env.DESKTOP_SIZE_MB, 10) || null,
    plataforma: 'windows',
    // Informativos (DESKTOP_VERSION_MINIMA / DESKTOP_VERSION_RECOMENDADA): null si no están definidas. No bloquean nada.
    ...versionesDeEntorno(),
    // Mac: solo se ofrece lo que ya está subido (cada enlace sale de una variable de entorno).
    android: {
      disponible: !!apk || !!urlAndroid(),
      url: apk || urlAndroid() ? `${base}/api/desktop/download-android` : null,
      sizeMB: (apk && apk.sizeMB) || parseInt(process.env.DESKTOP_ANDROID_SIZE_MB, 10) || null,
      version: apk ? apk.versionName : null,
    },
    mac: {
      disponible: !!(urlMac('arm64') || urlMac('x64')),
      arm64: urlMac('arm64') ? `${base}/api/desktop/download-mac?arch=arm64` : null,
      x64: urlMac('x64') ? `${base}/api/desktop/download-mac?arch=x64` : null,
      sizeMB: parseInt(process.env.DESKTOP_MAC_SIZE_MB, 10) || null,
    },
  });
});

router.get('/download-android', async (req, res) => {
  // Primero la última versión armada por GitHub (dirección fija del repositorio oficial); si no hay, la variable de entorno de siempre.
  const apk = await require('../lib/android-ultima').ultimaAndroid().catch(() => null);
  const u = apk ? apk.urlApk : urlAndroid();
  if (!u) return res.status(404).json({ error: 'La app de Android todavía no está disponible' });
  await contar(req, 'android');
  res.redirect(302, u);
});

router.get('/download-mac', async (req, res) => {
  const arch = req.query.arch === 'x64' ? 'x64' : 'arm64';
  const u = urlMac(arch);
  if (!u) return res.status(404).json({ error: 'La versión para Mac todavía no está disponible' });
  await contar(req, `mac-${arch}`);
  res.redirect(302, `${u}${u.includes('?') ? '&' : '?'}download=1`);
});

router.get('/download', async (req, res) => {
  const u = urlInstalador();
  if (!u) return res.status(404).json({ error: 'El instalador todavía no está disponible' });
  await contar(req, 'windows');
  res.redirect(302, `${u}${u.includes('?') ? '&' : '?'}download=1`);
});

// Alguien entró a /descargar desde el celular: Akira es de escritorio, así que le
// mandamos el enlace a su email para que lo abra en su computadora. No hace falta
// cuenta ni que el email exista en ningún lado — siempre responde igual.
router.post('/enviar-enlace', async (req, res) => {
  const tope = await consumir(`enlace-desc:ip:${req.ip}`, { max: 5, ventanaMs: 60 * 60e3 });
  if (!tope.ok) return res.status(429).json({ error: mensajeEspera(tope.reintentarEnSeg) });
  const e = S.validarEmail(req.body?.email);
  if (!e.ok) return res.status(400).json({ error: e.error });
  const topeEmail = await consumir(`enlace-desc:em:${e.valor}`, { max: 3, ventanaMs: 60 * 60e3 });
  if (!topeEmail.ok) return res.status(429).json({ error: mensajeEspera(topeEmail.reintentarEnSeg) });
  await enviarEnlaceDescarga(e.valor, descargas.limpiarOrigen(req.body?.origen)).catch((err) => logger.warn('[Descargas] no se pudo mandar el enlace: ' + err.message));
  res.json({ ok: true });
});

module.exports = router;
