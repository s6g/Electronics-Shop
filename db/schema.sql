-- schema.sql: run by setup.js as shop_owner. Drops and recreates everything (fresh demo).
-- The roles shop_owner and shop_app, and the database (owned by shop_owner), already exist.

DROP TABLE IF EXISTS order_lines, orders, products, users;

CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role          text NOT NULL DEFAULT 'Customer' CHECK (role IN ('Customer', 'Admin')),
  first_name    varchar(50)  NOT NULL,
  last_name     varchar(50)  NOT NULL,
  email         varchar(100) NOT NULL,
  password_hash char(60)     NOT NULL,            -- bcrypt
  phone         varchar(15),
  address       varchar(200),
  balance       numeric(10,2) DEFAULT 100.00 CHECK (balance >= 0),  -- the Starting Balance
  -- Customers have phone, address and a Balance; the Admin has none of them
  CHECK ((role = 'Customer' AND phone IS NOT NULL AND address IS NOT NULL AND balance IS NOT NULL)
      OR (role = 'Admin'    AND phone IS NULL     AND address IS NULL     AND balance IS NULL))
);
-- Ali@x.com and ali@x.com are the same email
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE products (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        varchar(100) NOT NULL UNIQUE,
  brand       varchar(50)  NOT NULL,
  category    text NOT NULL CHECK (category IN ('Phones', 'Laptops', 'Accessories')),
  price       numeric(7,2) NOT NULL CHECK (price > 0),       -- at most 99,999.99
  description varchar(1000) NOT NULL,              -- plain text, shown with textContent
  image       varchar(100) NOT NULL,               -- file name in public/media/products/
  brand_url   varchar(200) NOT NULL CHECK (brand_url LIKE 'https://%')
);

CREATE TABLE orders (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES users (id),
  status      text NOT NULL DEFAULT 'Placed' CHECK (status IN ('Placed', 'Cancelled')),
  total       numeric(12,2) NOT NULL CHECK (total > 0),   -- the Order Total, refunded as-is
  placed_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_lines (
  order_id       integer NOT NULL REFERENCES orders (id),
  product_id     integer NOT NULL REFERENCES products (id),
  quantity       smallint NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  purchase_price numeric(7,2) NOT NULL CHECK (purchase_price > 0),
  PRIMARY KEY (order_id, product_id)                 -- a Product appears once per Order
);

-- shop_app: only the SELECT/INSERT/UPDATE the routes need. No DELETE, TRUNCATE, CREATE or DROP.
REVOKE ALL ON users, products, orders, order_lines FROM PUBLIC;

GRANT SELECT ON users, products, orders, order_lines TO shop_app;
GRANT INSERT (first_name, last_name, email, password_hash, phone, address) ON users TO shop_app;  -- never role or balance
GRANT UPDATE (phone, address, balance) ON users TO shop_app;
GRANT UPDATE (price) ON products TO shop_app;
GRANT INSERT (customer_id, total) ON orders TO shop_app;                  -- status, id, placed_at take their defaults
GRANT UPDATE (status) ON orders TO shop_app;
GRANT INSERT ON order_lines TO shop_app;
