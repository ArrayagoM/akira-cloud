// services/shopify.flow.service.js
// Avisos por WhatsApp para pedidos de la tienda Shopify de Mimate, disparados
// por Shopify Flow ("Send HTTP request") cuando un pedido se paga o se despacha.
'use strict';

const crypto = require('crypto');
const logger = require('../config/logger');

let botManagerRef = null;
function configurarBotManager(bm) { botManagerRef = bm; }

// ── Secreto compartido ──────────────────────────────────────────────
// Comparación en tiempo constante. Si SHOPIFY_FLOW_SECRET no está configurado
// se rechaza todo (nunca "abierto por defecto").
function verificarSecreto(recibido, esperado = process.env.SHOPIFY_FLOW_SECRET) {
  if (!esperado || esperado.length < 16) return false;
  if (typeof recibido !== 'string' || !recibido) return false;
  const a = crypto.createHash('sha256').update(recibido).digest();
  const b = crypto.createHash('sha256').update(esperado).digest();
  return crypto.timingSafeEqual(a, b);
}

// ── Teléfono → JID de WhatsApp ──────────────────────────────────────
// Acepta E.164 (+54 9 11 5555-1234) y formatos locales argentinos.
function telefonoAJid(tel) {
  let d = String(tel ?? '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) {
    if (d.length === 12) d = '549' + d.slice(2);         // 54 + 10 dígitos → móvil 549
    if (d.startsWith('5490')) d = '549' + d.slice(4);
  } else {
    if (d.startsWith('0')) d = d.slice(1);
    if (d.length === 10) d = '549' + d;                  // número local sin país
    else if (d.length === 11 && d.startsWith('9')) d = '54' + d;
  }
  if (d.length < 11 || d.length > 15) return null;
  return `${d}@s.whatsapp.net`;
}

// ── Mensajes ────────────────────────────────────────────────────────
const limpio = (v, max = 120) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

function primerNombre(d) {
  return limpio(d.customerName || d.nombre || '').split(' ')[0] || '';
}

function armarMensaje(evento, d) {
  const nombre = primerNombre(d);
  const saludo = nombre ? `¡Hola ${nombre}!` : '¡Hola!';
  const pedido = limpio(d.orderName || d.pedido, 40);
  const ref = pedido ? ` *${pedido}*` : '';

  if (evento === 'paid') {
    const total = limpio(d.total, 30);
    const moneda = limpio(d.currency || d.moneda, 5);
    const monto = total ? `\n💰 Total: ${moneda ? moneda + ' ' : '$'}${total}` : '';
    return `${saludo} 🧉 Recibimos el pago de tu pedido${ref}. ¡Gracias por elegir Mimate!${monto}\nEn cuanto lo despachemos te avisamos por acá.`;
  }

  if (evento === 'fulfilled') {
    const carrier = limpio(d.carrier || d.transportista, 60);
    const nro = limpio(d.trackingNumber || d.tracking, 80);
    const url = limpio(d.trackingUrl, 300);
    let m = `${saludo} 📦 Tu pedido${ref} ya fue despachado.`;
    if (carrier) m += `\n🚚 Envío: ${carrier}`;
    if (nro) m += `\n🔎 Seguimiento: ${nro}`;
    if (url) m += `\n${url}`;
    return m + '\n¡Que lo disfrutes! 🧉';
  }
  return null;
}

// ── Idempotencia ────────────────────────────────────────────────────
// Flow reintenta ante errores/timeouts; evitamos avisarle dos veces al cliente.
const vistos = new Map(); // clave → timestamp
const TTL_MS = 24 * 60 * 60 * 1000;
function yaProcesado(clave) {
  const ahora = Date.now();
  for (const [k, t] of vistos) if (ahora - t > TTL_MS) vistos.delete(k);
  return vistos.has(clave);
}

// ── Proceso principal ───────────────────────────────────────────────
// Devuelve { status, body } listo para responder.
async function procesar(evento, datos) {
  const userId = process.env.MIMATE_USER_ID;
  if (!userId) {
    logger.error('[ShopifyFlow] MIMATE_USER_ID no configurado');
    return { status: 503, body: { error: 'Integración no configurada' } };
  }
  if (!botManagerRef) return { status: 503, body: { error: 'Bot no disponible' } };

  const jid = telefonoAJid(datos.phone || datos.telefono);
  if (!jid) {
    logger.warn(`[ShopifyFlow] ${evento} ${limpio(datos.orderName, 40)}: teléfono inválido o ausente`);
    // 200 para que Flow no reintente algo que nunca va a funcionar.
    return { status: 200, body: { ok: false, motivo: 'telefono_invalido' } };
  }

  const clave = `${evento}:${limpio(datos.orderId || datos.orderName, 60)}`;
  if (clave.endsWith(':')) return { status: 400, body: { error: 'Falta orderId u orderName' } };
  if (yaProcesado(clave)) return { status: 200, body: { ok: true, duplicado: true } };

  const texto = armarMensaje(evento, datos);
  const enviado = await botManagerRef.enviarMensajeExterno(userId, jid, texto).catch((e) => {
    logger.error(`[ShopifyFlow] error enviando: ${e.message}`);
    return false;
  });

  if (!enviado) {
    // 502 → Flow reintenta (la clave NO se marca como vista).
    return { status: 502, body: { ok: false, motivo: 'whatsapp_no_disponible' } };
  }
  vistos.set(clave, Date.now());
  logger.info(`[ShopifyFlow] ✅ ${evento} ${limpio(datos.orderName, 40)} → ${jid.slice(0, -15).replace(/.(?=.{4})/g, '*')}`);
  return { status: 200, body: { ok: true } };
}

module.exports = { configurarBotManager, verificarSecreto, telefonoAJid, armarMensaje, procesar, _vistos: vistos };
