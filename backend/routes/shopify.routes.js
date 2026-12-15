// routes/shopify.routes.js
// Webhooks de Shopify Flow (tienda Mimate). PÚBLICO: se autentica con secreto compartido.
//
//   POST /api/shopify/flow/paid        — pedido pagado
//   POST /api/shopify/flow/fulfilled   — pedido despachado
//
// En Shopify Flow: acción "Send HTTP request", método POST, header
//   X-Flow-Secret: <SHOPIFY_FLOW_SECRET>
//   Content-Type: application/json
// Body (campos de Flow entre {{ }}):
//   { "orderId": "{{order.id}}", "orderName": "{{order.name}}",
//     "customerName": "{{order.customer.firstName}}",
//     "phone": "{{order.phone}}",            // o shippingAddress.phone / customer.phone
//     "total": "{{order.totalPriceSet.shopMoney.amount}}",
//     "currency": "{{order.totalPriceSet.shopMoney.currencyCode}}",
//     // solo en fulfilled:
//     "carrier": "...", "trackingNumber": "...", "trackingUrl": "..." }
'use strict';

const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const svc = require('../services/shopify.flow.service');
const logger = require('../config/logger');

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes' },
});

function handler(evento) {
  return async (req, res) => {
    const secreto = req.get('x-flow-secret') || '';
    if (!svc.verificarSecreto(secreto)) {
      logger.warn(`[ShopifyFlow] secreto inválido desde ${req.ip} (${evento})`);
      return res.status(401).json({ error: 'No autorizado' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Body JSON inválido' });
    }
    try {
      const { status, body } = await svc.procesar(evento, req.body);
      return res.status(status).json(body);
    } catch (e) {
      logger.error(`[ShopifyFlow] ${evento}: ${e.message}`);
      return res.status(500).json({ error: 'Error interno' });
    }
  };
}

router.use(limiter);
router.post('/flow/paid', handler('paid'));
router.post('/flow/fulfilled', handler('fulfilled'));

module.exports = router;
