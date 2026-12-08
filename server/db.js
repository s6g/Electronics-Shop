// db.js: the only file that talks to PostgreSQL.
// The server connects as shop_app, which can only SELECT/INSERT/UPDATE what the routes need (see db/schema.sql).
// Every query is a fixed SQL string; user input only ever travels as a $1, $2 … parameter.
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  user: 'shop_app',
  password: process.env.DB_APP_PASSWORD,
  database: 'shop',
});

// PostgreSQL can drop an idle connection (for example when the db container restarts).
// Without this listener Node treats that as a crash and the whole server stops.
pool.on('error', (err) => console.error(`Database connection lost: ${err.message}`));

// One fixed statement for every Catalog search. A filter that wasn't sent is NULL and switches itself off.
// The sort value was already checked against the allow-list in routes/catalog.js.
const LIST_PRODUCTS = `
  SELECT id, name, brand, category, price, description, image, brand_url
  FROM products
  WHERE ($1::text IS NULL OR name ILIKE $1 OR brand ILIKE $1)
    AND ($2::text[] IS NULL OR category = ANY ($2))
    AND ($3::numeric IS NULL OR price <= $3)
  ORDER BY
    CASE WHEN $4 = 'price_asc'  THEN price END ASC,
    CASE WHEN $4 = 'price_desc' THEN price END DESC,
    name ASC`;

// q: search text or null · categories: array or null · maxPrice: "49.99" or null · sort: allow-listed value
async function listProducts({ q, categories, maxPrice, sort }) {
  // % and _ are LIKE wildcards: escape them (and the escape character itself) so they match literally
  const pattern = q === null ? null : '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  const result = await pool.query({
    name: 'list-products', // a named prepared statement: PostgreSQL parses it once and reuses it
    text: LIST_PRODUCTS,
    values: [pattern, categories, maxPrice, sort],
  });
  return result.rows;
}

// ── Accounts ───────────────────────────────────────────────────────────────

// Login: the email is matched ignoring capital letters, like the unique index on lower(email)
async function findUserByEmail(email) {
  const result = await pool.query({
    name: 'find-user-by-email',
    text: 'SELECT id, role, first_name, password_hash FROM users WHERE lower(email) = lower($1)',
    values: [email],
  });
  return result.rows[0] ?? null;
}

// Register: role and balance are never sent, so they take their defaults (Customer, 100.00).
// shop_app couldn't set them anyway (no INSERT permission on those columns).
// Returns null if the email is already registered: the unique index decides, so two sign-ups
// at the same moment can't both get through.
async function createCustomer({ firstName, lastName, email, passwordHash, phone, address }) {
  try {
    const result = await pool.query({
      name: 'create-customer',
      text: `INSERT INTO users (first_name, last_name, email, password_hash, phone, address)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, role, first_name`,
      values: [firstName, lastName, email, passwordHash, phone, address],
    });
    return result.rows[0];
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'users_email_unique') return null;
    throw err;
  }
}

// The Customer's own data only: the ID comes from the session, never from the request
async function getProfile(customerId) {
  const result = await pool.query({
    name: 'get-profile',
    text: `SELECT first_name, last_name, email, phone, address, balance
           FROM users WHERE id = $1 AND role = 'Customer'`,
    values: [customerId],
  });
  return result.rows[0];
}

// Phone and address only (shop_app may UPDATE nothing else on users except balance)
async function updateProfile(customerId, phone, address) {
  const result = await pool.query({
    name: 'update-profile',
    text: `UPDATE users SET phone = $2, address = $3
           WHERE id = $1 AND role = 'Customer'
           RETURNING phone, address`,
    values: [customerId, phone, address],
  });
  return result.rows[0];
}

// ── Orders ─────────────────────────────────────────────────────────────────

// Runs work(client) inside BEGIN … COMMIT on one connection. Rolls back if work returns null
// or { error }, or throws, so a half-finished Order or Refund is never saved.
async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query(result === null || result.error !== undefined ? 'ROLLBACK' : 'COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// The Cart as a table: one row per (product_id, quantity). The route already checked every value.
const CART = 'unnest($1::int[], $2::int[]) AS c(product_id, quantity)';

// Place Order: every price comes from the database, and all the money math happens in SQL.
// items: [{ productId, quantity }]. Returns { orderId, total }, or { error: 'product' | 'balance' }.
async function placeOrder(customerId, items) {
  const ids = items.map((i) => i.productId);
  const quantities = items.map((i) => i.quantity);
  return transaction(async (client) => {
    // 1. Lock the Products (FOR SHARE): an Admin price change waits until this Order is saved,
    //    so the Order Total and the Order Lines use the same prices
    const found = await client.query({
      name: 'lock-products',
      text: 'SELECT id FROM products WHERE id = ANY ($1::int[]) FOR SHARE',
      values: [ids],
    });
    if (found.rowCount !== ids.length) return { error: 'product' };

    // 2. The Order Total
    const sum = await client.query({
      name: 'order-total',
      text: `SELECT sum(p.price * c.quantity) AS total FROM ${CART} JOIN products p ON p.id = c.product_id`,
      values: [ids, quantities],
    });
    const total = sum.rows[0].total;

    // 3. Take the money only if the Balance covers it (a race between two Orders can't overspend:
    //    the second UPDATE waits for the first and re-checks balance >= total)
    const paid = await client.query({
      name: 'take-balance',
      text: `UPDATE users SET balance = balance - $2
             WHERE id = $1 AND role = 'Customer' AND balance >= $2
             RETURNING balance`,
      values: [customerId, total],
    });
    if (paid.rowCount === 0) return { error: 'balance' };

    // 4. The Order (status, id and placed_at take their defaults: it always starts Placed)
    const order = await client.query({
      name: 'insert-order',
      text: 'INSERT INTO orders (customer_id, total) VALUES ($1, $2) RETURNING id, total',
      values: [customerId, total],
    });
    const orderId = order.rows[0].id;

    // 5. The Order Lines keep today's price forever (the Purchase Price)
    await client.query({
      name: 'insert-order-lines',
      text: `INSERT INTO order_lines (order_id, product_id, quantity, purchase_price)
             SELECT $3, c.product_id, c.quantity, p.price FROM ${CART} JOIN products p ON p.id = c.product_id`,
      values: [ids, quantities, orderId],
    });
    return { orderId, total: order.rows[0].total, balance: paid.rows[0].balance };
  });
}

// The Customer's own Orders, newest first, each with its Order Lines.
// Money is sent as text ("24.50"), like everywhere else; json_build_object would turn it into a number.
async function listOrders(customerId) {
  const result = await pool.query({
    name: 'list-orders',
    text: `SELECT o.id, o.status, o.total, o.placed_at,
                  json_agg(json_build_object(
                    'name', p.name, 'quantity', l.quantity, 'purchase_price', l.purchase_price::text
                  ) ORDER BY p.name) AS lines
           FROM orders o
           JOIN order_lines l ON l.order_id = o.id
           JOIN products p ON p.id = l.product_id
           WHERE o.customer_id = $1
           GROUP BY o.id
           ORDER BY o.placed_at DESC, o.id DESC`,
    values: [customerId],
  });
  return result.rows;
}

// Cancel + Refund in one transaction. The WHERE does three checks at once: the Order exists,
// it belongs to this Customer (owner check) and it is still Placed, so a second Cancel refunds nothing.
// Returns { refund, balance }, or null if there is no Placed Order with that ID for this Customer.
async function cancelOrder(customerId, orderId) {
  return transaction(async (client) => {
    const cancelled = await client.query({
      name: 'cancel-order',
      text: `UPDATE orders SET status = 'Cancelled'
             WHERE id = $1 AND customer_id = $2 AND status = 'Placed'
             RETURNING total`,
      values: [orderId, customerId],
    });
    if (cancelled.rowCount === 0) return null;

    const refund = cancelled.rows[0].total;
    const wallet = await client.query({
      name: 'refund-balance',
      text: 'UPDATE users SET balance = balance + $2 WHERE id = $1 RETURNING balance',
      values: [customerId, refund],
    });
    return { refund, balance: wallet.rows[0].balance };
  });
}

// ── Admin ──────────────────────────────────────────────────────────────────

// Every Order, newest first, with its Order Lines and the Customer's name and email (no phone or address)
async function listAllOrders() {
  const result = await pool.query({
    name: 'list-all-orders',
    text: `SELECT o.id, o.status, o.total, o.placed_at,
                  u.first_name, u.last_name, u.email,
                  json_agg(json_build_object(
                    'name', p.name, 'quantity', l.quantity, 'purchase_price', l.purchase_price::text
                  ) ORDER BY p.name) AS lines
           FROM orders o
           JOIN users u ON u.id = o.customer_id
           JOIN order_lines l ON l.order_id = o.id
           JOIN products p ON p.id = l.product_id
           GROUP BY o.id, u.id
           ORDER BY o.placed_at DESC, o.id DESC`,
  });
  return result.rows;
}

// Change one Product's price. "old" is the same row before the UPDATE, so the log can show old → new.
// Returns { id, name, old_price, price }, or undefined if there is no Product with that ID.
async function updatePrice(productId, price) {
  const result = await pool.query({
    name: 'update-price',
    text: `UPDATE products p SET price = $2
           FROM products old
           WHERE p.id = $1 AND old.id = p.id
           RETURNING p.id, p.name, old.price AS old_price, p.price`,
    values: [productId, price],
  });
  return result.rows[0];
}

module.exports = {
  listProducts, findUserByEmail, createCustomer, getProfile, updateProfile,
  placeOrder, listOrders, cancelOrder,
  listAllOrders, updatePrice,
};
