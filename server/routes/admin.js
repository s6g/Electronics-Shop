// admin.js: the Admin's API (all Orders, price changes) and the Admin page itself.
// Everything here is behind requireAdmin (app.js): anyone else gets the plain 404.
const path = require('node:path');
const express = require('express');
const db = require('../db');

const api = express.Router();
const page = express.Router();

const MAX_INT = 2147483647;
const PRICE = /^\d{1,5}(\.\d{1,2})?$/; // up to 99,999.99, at most 2 decimals

function reject(req, res, field) {
  console.warn(`Rejected ${req.method} ${req.baseUrl}${req.path}: bad ${field}`);
  res.status(400).json({ error: `Invalid ${field}`, field });
}

// All Orders, read only
api.get('/orders', async (req, res) => {
  res.json(await db.listAllOrders());
});

// Body: { price } as text, e.g. "24.50" (exactly what the Admin typed in prompt(), so no float rounding)
api.put('/products/:id/price', async (req, res) => {
  const productId = Number(req.params.id);
  if (!/^\d{1,10}$/.test(req.params.id) || productId < 1 || productId > MAX_INT) return reject(req, res, 'product ID');
  const price = req.body?.price;
  if (typeof price !== 'string' || !PRICE.test(price) || Number(price) < 0.01) return reject(req, res, 'price');

  const product = await db.updatePrice(productId, price);
  if (product === undefined) return res.status(404).json({ error: 'No Product with that ID.' });
  console.log(`Price changed by Admin ${req.session.userId}: product ${product.id} (${product.name}) ${product.old_price} → ${product.price}`);
  res.json({ id: product.id, name: product.name, price: product.price });
});

// The Admin page: exactly these two files from private/, nothing else
const PRIVATE = path.join(__dirname, '..', '..', 'private');
page.get('/', (req, res) => res.sendFile(path.join(PRIVATE, 'admin.html')));
page.get('/admin.js', (req, res) => res.sendFile(path.join(PRIVATE, 'admin.js')));

module.exports = { api, page };
