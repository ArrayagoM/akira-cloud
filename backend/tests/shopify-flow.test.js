// tests/shopify-flow.test.js
'use strict';

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'test_key_de_al_menos_32_caracteres_1234';
const svc = require('../services/shopify.flow.service');

function assert(c, m) { if (!c) throw new Error(`FAIL: ${m}`); console.log(`  ✅ ${m}`); }
console.log('\n[shopify-flow] Tests:');

const SECRETO = 'secreto_de_prueba_largo_1234567890';
assert(svc.verificarSecreto(SECRETO, SECRETO) === true, 'secreto correcto');
assert(svc.verificarSecreto('otro', SECRETO) === false, 'secreto incorrecto');
assert(svc.verificarSecreto('', SECRETO) === false, 'secreto vacío');
assert(svc.verificarSecreto(undefined, SECRETO) === false, 'secreto ausente');
assert(svc.verificarSecreto('x', undefined) === false, 'sin secreto configurado rechaza todo');
assert(svc.verificarSecreto('corto', 'corto') === false, 'secreto configurado demasiado corto rechaza');

assert(svc.telefonoAJid('+54 9 11 5555-1234') === '5491155551234@s.whatsapp.net', 'E.164 móvil AR');
assert(svc.telefonoAJid('+541155551234') === '5491155551234@s.whatsapp.net', '54 sin 9 → 549');
assert(svc.telefonoAJid('011 5555-1234') === '5491155551234@s.whatsapp.net', 'local con 0');
assert(svc.telefonoAJid('1155551234') === '5491155551234@s.whatsapp.net', 'local 10 dígitos');
assert(svc.telefonoAJid('+598 99 123 456') === '59899123456@s.whatsapp.net', 'otro país se respeta');
assert(svc.telefonoAJid('') === null && svc.telefonoAJid(null) === null, 'vacío/null → null');
assert(svc.telefonoAJid('123') === null, 'demasiado corto → null');

const paid = svc.armarMensaje('paid', { customerName: 'Ana Pérez', orderName: '#1001', total: '15000', currency: 'ARS' });
assert(paid.includes('Hola Ana') && paid.includes('#1001') && paid.includes('ARS 15000'), 'mensaje paid');
const ful = svc.armarMensaje('fulfilled', { orderName: '#1001', carrier: 'Andreani', trackingNumber: 'AB123', trackingUrl: 'https://t.co/x' });
assert(ful.includes('despachado') && ful.includes('Andreani') && ful.includes('AB123') && ful.includes('https://t.co/x'), 'mensaje fulfilled');
assert(svc.armarMensaje('otro', {}) === null, 'evento desconocido → null');
assert(!svc.armarMensaje('paid', { customerName: 'A\nB', orderName: '#1\r\n2' }).includes('\r'), 'sanea saltos de línea en campos');

(async () => {
  process.env.MIMATE_USER_ID = 'user123';
  const enviados = [];
  let ok = true;
  svc.configurarBotManager({ enviarMensajeExterno: async (u, j, t) => { if (ok) enviados.push({ u, j, t }); return ok; } });

  let r = await svc.procesar('paid', { orderId: '1', orderName: '#1', phone: '+5491155551234', customerName: 'Ana' });
  assert(r.status === 200 && enviados.length === 1 && enviados[0].u === 'user123', 'envía por el bot de Mimate');
  r = await svc.procesar('paid', { orderId: '1', orderName: '#1', phone: '+5491155551234' });
  assert(r.status === 200 && r.body.duplicado && enviados.length === 1, 'reintento de Flow no duplica el aviso');
  r = await svc.procesar('fulfilled', { orderId: '1', orderName: '#1', phone: '+5491155551234' });
  assert(enviados.length === 2, 'paid y fulfilled del mismo pedido son avisos distintos');
  r = await svc.procesar('paid', { orderId: '2', phone: 'abc' });
  assert(r.status === 200 && r.body.motivo === 'telefono_invalido', 'teléfono inválido → 200 sin reintento');
  r = await svc.procesar('paid', { phone: '+5491155551234' });
  assert(r.status === 400, 'sin orderId/orderName → 400');
  ok = false;
  r = await svc.procesar('paid', { orderId: '3', phone: '+5491155551234' });
  assert(r.status === 502, 'WhatsApp caído → 502 (Flow reintenta)');
  ok = true;
  r = await svc.procesar('paid', { orderId: '3', phone: '+5491155551234' });
  assert(r.status === 200 && !r.body.duplicado, 'tras el fallo, el reintento sí se envía');
  delete process.env.MIMATE_USER_ID;
  r = await svc.procesar('paid', { orderId: '4', phone: '+5491155551234' });
  assert(r.status === 503, 'sin MIMATE_USER_ID → 503');
  console.log('\n[shopify-flow] OK\n');
})().catch((e) => { console.error(e.message); process.exit(1); });
