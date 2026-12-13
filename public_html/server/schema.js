'use strict';
/**
 * Skema database (DDL) + migrasi ringan berbasis PRAGMA user_version.
 */
const { db, exec } = require('./lib/db');

const SCHEMA_VERSION = 1;

const TABLES = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT    DEFAULT '',
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'member',
  status        TEXT    NOT NULL DEFAULT 'active',
  address       TEXT    DEFAULT '',
  city          TEXT    DEFAULT '',
  province      TEXT    DEFAULT '',
  postal        TEXT    DEFAULT '',
  birthday      TEXT    DEFAULT '',
  avatar        TEXT    DEFAULT '',
  points        INTEGER NOT NULL DEFAULT 0,
  notes         TEXT    DEFAULT '',
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL,
  last_login_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, status);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER,
  csrf         TEXT NOT NULL,
  anon_key     TEXT,
  ip           TEXT DEFAULT '',
  ua           TEXT DEFAULT '',
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  icon        TEXT DEFAULT '🏷️',
  description TEXT DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  slug           TEXT NOT NULL UNIQUE,
  description    TEXT DEFAULT '',
  price          INTEGER NOT NULL DEFAULT 0,
  discount_price INTEGER,
  cost           INTEGER NOT NULL DEFAULT 0,
  stock          INTEGER NOT NULL DEFAULT 0,
  sizes          TEXT DEFAULT '[]',
  colors         TEXT DEFAULT '[]',
  images         TEXT DEFAULT '[]',
  material       TEXT DEFAULT '',
  badge          TEXT DEFAULT '',
  weight         INTEGER NOT NULL DEFAULT 250,
  is_active      INTEGER NOT NULL DEFAULT 1,
  is_featured    INTEGER NOT NULL DEFAULT 0,
  is_custom      INTEGER NOT NULL DEFAULT 0,
  views          INTEGER NOT NULL DEFAULT 0,
  sold           INTEGER NOT NULL DEFAULT 0,
  rating         REAL NOT NULL DEFAULT 0,
  rating_count   INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active, created_at);
`;

const TABLES_ORDERS = `
CREATE TABLE IF NOT EXISTS carts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  anon_key   TEXT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size       TEXT DEFAULT '',
  color      TEXT DEFAULT '',
  qty        INTEGER NOT NULL DEFAULT 1,
  design_note TEXT DEFAULT '',
  design_file TEXT DEFAULT '',
  unit_price INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_carts_user ON carts(user_id);
CREATE INDEX IF NOT EXISTS idx_carts_anon ON carts(anon_key);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL UNIQUE,
  invoice_no      TEXT,
  user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  guest_email     TEXT DEFAULT '',
  guest_name      TEXT DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending',
  payment_method  TEXT DEFAULT 'transfer',
  payment_status  TEXT DEFAULT 'unpaid',
  payment_proof   TEXT DEFAULT '',
  paid_at         TEXT,
  receiver_name   TEXT NOT NULL,
  receiver_phone  TEXT NOT NULL,
  address         TEXT NOT NULL,
  city            TEXT NOT NULL,
  province        TEXT DEFAULT '',
  postal          TEXT DEFAULT '',
  courier         TEXT DEFAULT 'JNE',
  service         TEXT DEFAULT 'REG',
  shipping_cost   INTEGER NOT NULL DEFAULT 0,
  subtotal        INTEGER NOT NULL DEFAULT 0,
  discount        INTEGER NOT NULL DEFAULT 0,
  promo_code      TEXT DEFAULT '',
  total           INTEGER NOT NULL DEFAULT 0,
  cost_total      INTEGER NOT NULL DEFAULT 0,
  points_earned   INTEGER NOT NULL DEFAULT 0,
  points_used     INTEGER NOT NULL DEFAULT 0,
  note            TEXT DEFAULT '',
  admin_note      TEXT DEFAULT '',
  tracking_number TEXT DEFAULT '',
  is_custom       INTEGER NOT NULL DEFAULT 0,
  cancel_reason   TEXT DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  variant     TEXT DEFAULT '',
  qty         INTEGER NOT NULL DEFAULT 1,
  unit_price  INTEGER NOT NULL DEFAULT 0,
  unit_cost   INTEGER NOT NULL DEFAULT 0,
  image       TEXT DEFAULT '',
  design_note TEXT DEFAULT '',
  design_file TEXT DEFAULT '',
  total       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS order_history (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id  INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status    TEXT NOT NULL,
  message   TEXT DEFAULT '',
  actor     TEXT DEFAULT 'system',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hist_order ON order_history(order_id, created_at);
`;

const TABLES_FINANCE = `
CREATE TABLE IF NOT EXISTS accounts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL DEFAULT 'cash',
  balance    INTEGER NOT NULL DEFAULT 0,
  opening    INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1,
  sort       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  icon       TEXT DEFAULT '📦',
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`;

const TABLES_TX = `
CREATE TABLE IF NOT EXISTS transactions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ref          TEXT NOT NULL UNIQUE,
  type         TEXT NOT NULL,
  date         TEXT NOT NULL,
  account_id   INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  category     TEXT DEFAULT '',
  category_id  INTEGER REFERENCES expense_categories(id) ON DELETE SET NULL,
  description  TEXT NOT NULL,
  amount       INTEGER NOT NULL,
  method       TEXT DEFAULT 'cash',
  reference_no TEXT DEFAULT '',
  source       TEXT DEFAULT 'manual',
  order_id     INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_cash      INTEGER NOT NULL DEFAULT 1,
  direction    INTEGER NOT NULL DEFAULT 1,
  payment_channel TEXT DEFAULT '',
  note         TEXT DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date, type);
CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions(type, date);
CREATE INDEX IF NOT EXISTS idx_tx_order ON transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_tx_cat ON transactions(category_id);

CREATE TABLE IF NOT EXISTS customer_debts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  phone      TEXT DEFAULT '',
  amount     INTEGER NOT NULL DEFAULT 0,
  paid       INTEGER NOT NULL DEFAULT 0,
  due_date   TEXT,
  order_id   INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  status     TEXT NOT NULL DEFAULT 'open',
  note       TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debt_status ON customer_debts(status);
`;

const TABLES_OTHERS = `
CREATE TABLE IF NOT EXISTS promos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  type         TEXT NOT NULL DEFAULT 'percent',
  value        INTEGER NOT NULL DEFAULT 0,
  max_discount INTEGER,
  min_purchase INTEGER NOT NULL DEFAULT 0,
  quota        INTEGER,
  used         INTEGER NOT NULL DEFAULT 0,
  start_date   TEXT NOT NULL,
  end_date     TEXT NOT NULL,
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS testimonials (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name       TEXT NOT NULL,
  product    TEXT DEFAULT '',
  rating     INTEGER NOT NULL DEFAULT 5,
  message    TEXT NOT NULL,
  photo      TEXT DEFAULT '',
  order_id   INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  status     TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_testi_status ON testimonials(status, created_at);

CREATE TABLE IF NOT EXISTS banners (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  subtitle   TEXT DEFAULT '',
  image      TEXT DEFAULT '',
  link       TEXT DEFAULT '',
  cta_label  TEXT DEFAULT 'Belanja Sekarang',
  sort       INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`;

const TABLES_LOGS = `
CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name  TEXT DEFAULT '',
  action     TEXT NOT NULL,
  entity     TEXT DEFAULT '',
  entity_id  TEXT DEFAULT '',
  detail     TEXT DEFAULT '',
  ip         TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action, created_at);

CREATE TABLE IF NOT EXISTS design_requests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT NOT NULL UNIQUE,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  phone        TEXT NOT NULL,
  email        TEXT DEFAULT '',
  product_type TEXT DEFAULT 'Kaos',
  quantity     INTEGER NOT NULL DEFAULT 1,
  size         TEXT DEFAULT '',
  color        TEXT DEFAULT '',
  material     TEXT DEFAULT '',
  deadline     TEXT,
  budget       INTEGER,
  description  TEXT NOT NULL,
  file         TEXT DEFAULT '',
  filename     TEXT DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'baru',
  estimate     INTEGER,
  admin_note   TEXT DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dr_status ON design_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_dr_user ON design_requests(user_id, created_at);

CREATE TABLE IF NOT EXISTS login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL,
  ip         TEXT DEFAULT '',
  success    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempt_email ON login_attempts(email, created_at);

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL
);
`;

/* --------------------------- Migrasi & setup --------------------------- */

/** Tambah kolom yang belum ada pada DB lama (idempotent) */
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrate() {
  exec(TABLES);
  exec(TABLES_ORDERS);
  exec(TABLES_FINANCE);
  exec(TABLES_TX);
  exec(TABLES_OTHERS);
  exec(TABLES_LOGS);

  ensureColumn('transactions', 'direction', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('transactions', 'payment_channel', "TEXT DEFAULT ''");
  ensureColumn('orders', 'paid_amount', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'low_stock_alert', 'INTEGER NOT NULL DEFAULT 5');

  const row = db.prepare('PRAGMA user_version').get();
  const current = row ? Number(Object.values(row)[0]) : 0;
  if (current < SCHEMA_VERSION) {
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
}

module.exports = { migrate, SCHEMA_VERSION, TABLES, TABLES_ORDERS, TABLES_FINANCE, TABLES_TX, TABLES_OTHERS, TABLES_LOGS };




