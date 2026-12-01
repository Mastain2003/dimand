-- Part 2: customer types, customers without login (institution, DCS, direct retailer, FOC), open routes,
-- and ledgers/payments that can also belong to a "customer" (institutions).

-- Customer types and their rules. Rules can be changed later without code (e.g. give direct retailers a ledger).
CREATE TABLE customer_types (
  code TEXT PRIMARY KEY, label TEXT NOT NULL,
  has_login INTEGER NOT NULL,       -- can log in
  has_ledger INTEGER NOT NULL,      -- keeps a balance, payments
  in_sales INTEGER NOT NULL,        -- counted in sales reports unless the report says otherwise (FOC = free issue is not)
  sort INTEGER NOT NULL DEFAULT 0
);
INSERT INTO customer_types(code,label,has_login,has_ledger,in_sales,sort) VALUES
 ('distributor','Distributor',1,1,1,1),
 ('institution','Institution',0,1,1,3),
 ('dcs','DCS',0,0,1,4),
 ('direct_retailer','Direct Retailer',0,0,1,5),
 ('foc','FOC (free issue)',0,0,0,6);

-- An open route is not tied to cities (e.g. "Republic Day", "DCS Supply From Ratlam"); customers on it may have no city.
ALTER TABLE routes ADD COLUMN open_route INTEGER NOT NULL DEFAULT 0;

-- Customers who do not log in (staff enter their demands). Distributors and their retailers keep their own tables.
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,                     -- lower-case, single spaces: used to match old sales and imports
  type TEXT NOT NULL REFERENCES customer_types(code),
  city_id INTEGER REFERENCES cities(id),             -- a customer with a city follows that city's route
  route_id INTEGER REFERENCES routes(id),            -- no city: an open route
  price_list_id INTEGER REFERENCES price_lists(id),
  mobile TEXT, gstin TEXT, address TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_customers_type ON customers(type);

-- Rebuild three tables so that account_type / from_type may also be 'customer' (SQLite cannot change a CHECK in place).
CREATE TABLE ledger_entries_new (
  id INTEGER PRIMARY KEY,
  account_type TEXT NOT NULL CHECK (account_type IN ('retailer','distributor','customer')),
  account_id INTEGER NOT NULL,
  entry_date TEXT NOT NULL,
  session TEXT CHECK (session IN ('AM','PM')),
  dr_paise INTEGER NOT NULL DEFAULT 0,
  cr_paise INTEGER NOT NULL DEFAULT 0,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO ledger_entries_new(id,account_type,account_id,entry_date,session,dr_paise,cr_paise,source_type,source_id,created_at)
  SELECT id,account_type,account_id,entry_date,session,dr_paise,cr_paise,source_type,source_id,created_at FROM ledger_entries;
DROP TABLE ledger_entries;
ALTER TABLE ledger_entries_new RENAME TO ledger_entries;
CREATE INDEX idx_led_acc ON ledger_entries(account_type, account_id, entry_date);

CREATE TABLE account_balances_new (
  account_type TEXT NOT NULL CHECK (account_type IN ('retailer','distributor','customer')),
  account_id INTEGER NOT NULL,
  balance_paise INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_type, account_id)
);
INSERT INTO account_balances_new(account_type,account_id,balance_paise) SELECT account_type,account_id,balance_paise FROM account_balances;
DROP TABLE account_balances;
ALTER TABLE account_balances_new RENAME TO account_balances;

CREATE TABLE payments_new (
  id INTEGER PRIMARY KEY,
  from_type TEXT NOT NULL CHECK (from_type IN ('retailer','distributor','customer')),
  from_id INTEGER NOT NULL,
  to_type TEXT NOT NULL CHECK (to_type IN ('distributor','company')),
  to_id INTEGER,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  mode TEXT, pay_date TEXT NOT NULL, note TEXT,
  reversed_of INTEGER REFERENCES payments_new(id),   -- becomes payments(id) after the rename below
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO payments_new(id,from_type,from_id,to_type,to_id,amount_paise,mode,pay_date,note,reversed_of,created_by,created_at)
  SELECT id,from_type,from_id,to_type,to_id,amount_paise,mode,pay_date,note,reversed_of,created_by,created_at FROM payments;
DROP TABLE payments;
ALTER TABLE payments_new RENAME TO payments;
