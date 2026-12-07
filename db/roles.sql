-- roles.sql: run ONCE, before setup.js, as the PostgreSQL superuser:
--   psql -U postgres -f db/roles.sql
-- psql asks for each password (type the values from .env), so no password is saved in a file or in shell history.
\set ON_ERROR_STOP on

CREATE ROLE shop_owner LOGIN;   -- runs setup.js, owns the tables
CREATE ROLE shop_app LOGIN;     -- the Express server connects as this
\password shop_owner
\password shop_app

CREATE DATABASE shop OWNER shop_owner;
REVOKE CONNECT ON DATABASE shop FROM PUBLIC;
GRANT CONNECT ON DATABASE shop TO shop_app;   -- shop_owner connects as the owner
