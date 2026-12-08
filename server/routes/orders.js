// orders.js: Place Order, the Customer's Orders, and Cancel.
// /api/customer/* is already behind requireCustomer (app.js), and the Customer ID always comes
// from the session, so a changed ID in Burp only ever finds the Customer's own Orders.
const express = require('express');
const db = require('../db');

const router = express.Router();

const MAX_INT = 2147483647; // PostgreSQL integer limit: a bigger ID would be a database error, not a 400
const isId = (v) => Number.isInteger(v) && v >= 1 && v <= MAX_INT;
const isQuantity = (v) => Number.isInteger(v) && v >= 1 && v <= 10;

function reject(req, res, field) {
  console.warn(`Rejected ${req.method} ${req.baseUrl}${req.path}: bad ${field}`);
  res.status(400).json({ error: `Invalid ${field}`, field });
}

// Place Order. The browser Cart is never trusted (ADR 0003): only productId and quantity are read,
// and any price sent is ignored. Prices and the Order Total come from the database.
router.post('/customer/orders', async (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) return reject(req, res, 'items');
  for (const item of items) {
    if (typeof item !== 'object' || item === null) return reject(req, res, 'items');
    if (!isId(item.productId)) return reject(req, res, 'productId');
    if (!isQuantity(item.quantity)) return reject(req, res, 'quantity');
  }
  const cart = items.map(({ productId, quantity }) => ({ productId, quantity }));
  if (new Set(cart.map((i) => i.productId)).size !== cart.length) return reject(req, res, 'items');

  const customerId = req.session.userId;
  const result = await db.placeOrder(customerId, cart);
  if (result.error === 'product') return reject(req, res, 'productId');
  if (result.error === 'balance') {
    console.warn(`Order refused: customer ${customerId}, Balance too low`);
    return res.status(409).json({ error: 'Your Balance is too low for this Order.' });
  }
  console.log(`Order ${result.orderId} placed: customer ${customerId}, total ${result.total}`);
  res.status(201).json(result);
});

router.get('/customer/orders', async (req, res) => {
  res.json(await db.listOrders(req.session.userId));
});

// Cancel: only the Customer's own Order, only while Placed. The Refund is in the same transaction.
router.post('/customer/orders/:id/cancel', async (req, res) => {
  const orderId = Number(req.params.id);
  if (!/^\d{1,10}$/.test(req.params.id) || !isId(orderId)) return reject(req, res, 'order ID');

  const customerId = req.session.userId;
  const result = await db.cancelOrder(customerId, orderId);
  // One answer for "not yours", "doesn't exist" and "already cancelled", so the reply reveals nothing
  if (result === null) return res.status(404).json({ error: 'No Placed Order with that ID.' });
  console.log(`Order ${orderId} cancelled: customer ${customerId}, refund ${result.refund}`);
  res.json(result);
});

module.exports = router;
