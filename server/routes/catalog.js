// catalog.js: GET /api/products, for anyone (Visitors too).
// Input rules (design summary): bad input is rejected with 400, never stripped or rewritten.
const express = require('express');
const db = require('../db');

const router = express.Router();

const CATEGORIES = ['Phones', 'Laptops', 'Accessories'];
const SORTS = ['price_asc', 'price_desc', 'name'];
const PRICE = /^\d{1,5}(\.\d{1,2})?$/; // 0 to 99,999.99, at most 2 decimals

// Logs the field name only, never the rejected value (Security Ch. 2: logging)
function reject(res, field) {
  console.warn(`Rejected GET /api/products: bad ${field}`);
  return res.status(400).json({ error: `Invalid ${field}` });
}

router.get('/products', async (req, res) => {
  // Only these four fields are read; anything else in the query is ignored
  const { q, category, maxPrice, sort } = req.query;

  // q: optional text, up to 50 characters
  if (q !== undefined && (typeof q !== 'string' || q.length > 50)) return reject(res, 'q');

  // category: may be sent several times, each one of the fixed list, none repeated
  const categories = category === undefined ? [] : [category].flat();
  if (!categories.every((c) => CATEGORIES.includes(c)) || new Set(categories).size !== categories.length) {
    return reject(res, 'category');
  }

  // maxPrice: optional number from 0 to 99,999.99
  if (maxPrice !== undefined && (typeof maxPrice !== 'string' || !PRICE.test(maxPrice))) return reject(res, 'maxPrice');

  // sort: allow-list only (defaults to price low to high)
  const sortBy = sort ?? 'price_asc';
  if (!SORTS.includes(sortBy)) return reject(res, 'sort');

  const text = q === undefined ? '' : q.trim();
  const products = await db.listProducts({
    q: text === '' ? null : text,
    categories: categories.length === 0 ? null : categories,
    maxPrice: maxPrice ?? null,
    sort: sortBy,
  });
  res.json(products);
});

module.exports = router;
