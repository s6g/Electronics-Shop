// setup.js: builds a fresh demo database. Run with:
//   docker compose run --rm web node db/setup.js
// Connects as shop_owner, runs schema.sql (drops everything), then adds the Products and the Admin.
// All of it is one transaction: if any step fails, the database is left as it was.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const bcrypt = require('bcrypt');

const ADMIN_EMAIL = 'admin@shop.local';
// The register rule: English keyboard characters only, 8 to 64, with a letter, a number and a symbol.
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*[0-9])(?=.*[!-\/:-@\[-`{-~])[!-~]{8,64}$/;
const IMAGE_DIR = path.join(__dirname, '..', 'public', 'media', 'products');

// Made-up low prices: most under $100, so the $100 Starting Balance buys real Orders.
const PRODUCTS = [
  // Phones
  { name: 'Galaxy A15', brand: 'Samsung', category: 'Phones', price: '89.99', image: 'samsung-galaxy-a15.jpg', brand_url: 'https://www.samsung.com',
    description: 'A 6.5-inch phone with a bright display, a triple camera and a battery that lasts all day.' },
  { name: 'Redmi Note 13', brand: 'Xiaomi', category: 'Phones', price: '79.00', image: 'xiaomi-redmi-note-13.jpg', brand_url: 'https://www.mi.com',
    description: 'A large AMOLED screen, fast charging and plenty of storage for photos and apps.' },
  { name: 'Moto G Play', brand: 'Motorola', category: 'Phones', price: '59.50', image: 'motorola-moto-g-play.jpg', brand_url: 'https://www.motorola.com',
    description: 'A simple, sturdy phone with a big battery. A good first phone or a spare.' },
  { name: 'iPhone 15', brand: 'Apple', category: 'Phones', price: '149.00', image: 'apple-iphone-15.jpg', brand_url: 'https://www.apple.com',
    description: 'A 6.1-inch phone with a 48 MP main camera and USB-C charging.' },
  // Laptops
  { name: 'IdeaPad Slim 3', brand: 'Lenovo', category: 'Laptops', price: '95.00', image: 'lenovo-ideapad-slim-3.jpg', brand_url: 'https://www.lenovo.com',
    description: 'A thin 15-inch laptop for study and everyday work, with a full-size keyboard.' },
  { name: 'Aspire 3', brand: 'Acer', category: 'Laptops', price: '84.99', image: 'acer-aspire-3.jpg', brand_url: 'https://www.acer.com',
    description: 'A budget 15.6-inch laptop with a Full HD screen and quick SSD storage.' },
  { name: 'Pavilion 15', brand: 'HP', category: 'Laptops', price: '99.00', image: 'hp-pavilion-15.jpg', brand_url: 'https://www.hp.com',
    description: 'A 15.6-inch laptop with a backlit keyboard and stereo speakers.' },
  { name: 'XPS 13', brand: 'Dell', category: 'Laptops', price: '189.99', image: 'dell-xps-13.jpg', brand_url: 'https://www.dell.com',
    description: 'A premium 13-inch laptop with a nearly borderless screen and an aluminium body.' },
  // Accessories
  { name: 'PowerCore 10000', brand: 'Anker', category: 'Accessories', price: '12.99', image: 'anker-powercore-10000.jpg', brand_url: 'https://www.anker.com',
    description: 'A pocket-size power bank that charges a phone about two times.' },
  { name: 'MX Master 3S', brand: 'Logitech', category: 'Accessories', price: '24.50', image: 'logitech-mx-master-3s.jpg', brand_url: 'https://www.logitech.com',
    description: 'A wireless mouse with quiet clicks and a fast scroll wheel.' },
  { name: 'WH-1000XM5', brand: 'Sony', category: 'Accessories', price: '45.00', image: 'sony-wh-1000xm5.jpg', brand_url: 'https://www.sony.com',
    description: 'Wireless over-ear headphones with noise cancelling and long battery life.' },
  { name: 'Flip 6', brand: 'JBL', category: 'Accessories', price: '29.99', image: 'jbl-flip-6.jpg', brand_url: 'https://www.jbl.com',
    description: 'A waterproof portable speaker with loud, clear sound.' },
];

// Checks the list against the database rules before touching the database.
function checkProducts() {
  assert.equal(new Set(PRODUCTS.map((p) => p.name)).size, PRODUCTS.length, 'Product names must be unique');
  for (const p of PRODUCTS) {
    assert.ok(p.name.length <= 100 && p.brand.length <= 50 && p.description.length <= 1000, `${p.name}: text too long`);
    assert.ok(['Phones', 'Laptops', 'Accessories'].includes(p.category), `${p.name}: bad category`);
    assert.match(p.price, /^\d{1,5}\.\d{2}$/, `${p.name}: price must be 0.01 to 99,999.99 with 2 decimals`);
    assert.ok(Number(p.price) > 0, `${p.name}: price must be above 0`);
    assert.match(p.image, /^[a-z0-9-]+\.jpg$/, `${p.name}: bad image name`);
    assert.match(p.brand_url, /^https:\/\/[a-z0-9.-]+$/, `${p.name}: brand_url must be an https:// site`);
  }
}

async function main() {
  const { DB_HOST, DB_OWNER_PASSWORD, ADMIN_PASSWORD } = process.env;
  if (!DB_OWNER_PASSWORD) throw new Error('DB_OWNER_PASSWORD is missing from .env');
  if (!ADMIN_PASSWORD || !PASSWORD_RULE.test(ADMIN_PASSWORD)) {
    throw new Error('ADMIN_PASSWORD is missing from .env or breaks the password rule');
  }
  checkProducts();

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const adminHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

  const client = new Client({ host: DB_HOST, user: 'shop_owner', password: DB_OWNER_PASSWORD, database: 'shop' });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(schema);
    for (const p of PRODUCTS) {
      await client.query(
        'INSERT INTO products (name, brand, category, price, description, image, brand_url) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [p.name, p.brand, p.category, p.price, p.description, p.image, p.brand_url],
      );
    }
    // The Admin has no phone, address or Balance (balance would otherwise default to 100.00).
    await client.query(
      `INSERT INTO users (role, first_name, last_name, email, password_hash, phone, address, balance)
       VALUES ('Admin', 'Shop', 'Admin', $1, $2, NULL, NULL, NULL)`,
      [ADMIN_EMAIL, adminHash],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }

  console.log(`Setup done: ${PRODUCTS.length} Products and the Admin (${ADMIN_EMAIL}).`);
  const missing = PRODUCTS.filter((p) => !fs.existsSync(path.join(IMAGE_DIR, p.image))).map((p) => p.image);
  if (missing.length) console.warn(`Images not in public/media/products yet: ${missing.join(', ')}`);
}

main().catch((err) => {
  console.error('Setup failed:', err.message); // message only: never the password or the hash
  process.exitCode = 1;
});
