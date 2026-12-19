CREATE TABLE IF NOT EXISTS bans (
  device TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One free trial per machine (device = hash of the machine id), so reinstalling cannot restart it.
CREATE TABLE IF NOT EXISTS trials (
  device TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- When a known machine last contacted the server, for the admin statistics.
CREATE TABLE IF NOT EXISTS seen (
  device TEXT PRIMARY KEY,
  last_seen INTEGER NOT NULL
);

-- Exactly two passes: 1 day and 1 week. Only the price is edited from the admin page.
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,              -- whole rupees
  days INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO plans (id, name, price, days) VALUES
  (1, '1 day', 3, 1),
  (2, '1 week', 10, 7);
-- Older databases had 4 plans: plan 2 becomes the week (taking the old 7-day price), the rest go.
UPDATE plans SET name = '1 week', days = 7,
  price = COALESCE((SELECT price FROM plans WHERE id = 4), price) WHERE id = 2 AND days <> 7;
DELETE FROM plans WHERE id NOT IN (1, 2);

-- amount and days are copied from the plan, so later price changes do not touch old orders.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,                 -- Razorpay order id
  device TEXT NOT NULL,                -- empty until the code is used in the app
  code TEXT,                           -- what the buyer pastes into the app
  plan_name TEXT NOT NULL,
  amount INTEGER NOT NULL,             -- paise
  days INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  payment_id TEXT UNIQUE,
  paid_at INTEGER,                     -- NULL until a verified payment
  expires_at INTEGER                   -- fixed at payment time
);
CREATE INDEX IF NOT EXISTS orders_device ON orders (device, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS orders_code ON orders (code);

-- Per-version kill switch for the app. A version not listed here counts as active.
-- status: active | soft_update (recommend upgrade) | blocked (app refuses to run).
CREATE TABLE IF NOT EXISTS releases (
  version TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'soft_update', 'blocked'))
);
