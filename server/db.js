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

module.exports = { listProducts, findUserByEmail, createCustomer, getProfile, updateProfile };
