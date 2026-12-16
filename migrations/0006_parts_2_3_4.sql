-- Parts 2-4: unified sales facts (live + old history), customer orders, distributor own demand, product visibility,
-- "count as" for comparison, report sets and saved reports, name aliases, schemes.

INSERT INTO customer_types(code,label,has_login,has_ledger,in_sales,sort) VALUES ('retailer','Retailer (under a distributor)',1,1,1,2);

-- Comparison only: a product can count as another one in reports (e.g. Plain Peda counts as Map Peda). Ordering is unaffected.
ALTER TABLE products ADD COLUMN count_as INTEGER REFERENCES products(id);
-- Which customer types may see a product. No rows = everybody. Types: distributor, retailer, institution, dcs, direct_retailer, foc.
CREATE TABLE product_visibility (
  product_id INTEGER NOT NULL REFERENCES products(id),
  type_code TEXT NOT NULL REFERENCES customer_types(code),
  PRIMARY KEY (product_id, type_code)
);

-- One row per date x buyer x product (x session for live data; session '' for old history).
-- level 'company'     = company dispatches to a buyer (distributor or customer);  type_code = the buyer's customer type
-- level 'distributor' = distributor dispatches to its retailers;                  party = the selling distributor, type_code 'retailer'
CREATE TABLE sales_fact (
  sale_date TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('company','distributor')),
  party_type TEXT NOT NULL CHECK (party_type IN ('distributor','customer')),
  party_id INTEGER NOT NULL,
  type_code TEXT NOT NULL,
  city_id INTEGER, route_id INTEGER,
  product_id INTEGER NOT NULL, group_id INTEGER,
  session TEXT NOT NULL DEFAULT '',
  src TEXT NOT NULL DEFAULT 'live',          -- 'live' (app) or 'hist' (imported old report)
  qty_base REAL NOT NULL, amount_paise INTEGER NOT NULL,
  PRIMARY KEY (sale_date, level, party_type, party_id, product_id, session)
);
CREATE INDEX idx_sf_prod ON sales_fact(product_id, sale_date);
CREATE INDEX idx_sf_lvl ON sales_fact(level, sale_date);
CREATE TABLE sales_fact_m (
  month TEXT NOT NULL,
  level TEXT NOT NULL, party_type TEXT NOT NULL, party_id INTEGER NOT NULL, type_code TEXT NOT NULL,
  city_id INTEGER, route_id INTEGER, product_id INTEGER NOT NULL, group_id INTEGER, session TEXT NOT NULL DEFAULT '',
  qty_base REAL NOT NULL, amount_paise INTEGER NOT NULL,
  PRIMARY KEY (month, level, party_type, party_id, product_id, session)
);
INSERT INTO sales_fact(sale_date,level,party_type,party_id,type_code,city_id,route_id,product_id,group_id,session,src,qty_base,amount_paise)
  SELECT sale_date,level,'distributor',distributor_id,CASE level WHEN 'company' THEN 'distributor' ELSE 'retailer' END,city_id,route_id,product_id,group_id,session,'live',qty_base,amount_paise FROM sales_daily;
INSERT INTO sales_fact_m(month,level,party_type,party_id,type_code,city_id,route_id,product_id,group_id,session,qty_base,amount_paise)
  SELECT month,level,'distributor',distributor_id,CASE level WHEN 'company' THEN 'distributor' ELSE 'retailer' END,city_id,route_id,product_id,group_id,session,qty_base,amount_paise FROM sales_monthly;

-- Distributor's own demand (own stock/shop): added to the same AM/PM company order as the retailer demands.
CREATE TABLE distributor_own_lines (
  id INTEGER PRIMARY KEY,
  distributor_id INTEGER NOT NULL REFERENCES distributors(id),
  demand_date TEXT NOT NULL, session TEXT NOT NULL CHECK (session IN ('AM','PM')),
  items_json TEXT NOT NULL,
  company_order_id INTEGER REFERENCES company_orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_own_dist ON distributor_own_lines(distributor_id, demand_date, session);

-- Orders entered by company staff for customers without login (institution, DCS, direct retailer, FOC)
CREATE TABLE customer_orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_date TEXT NOT NULL, session TEXT CHECK (session IN ('AM','PM')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','part_dispatched','dispatched','cancelled')),
  items_json TEXT NOT NULL, note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_corders ON customer_orders(customer_id, order_date);
CREATE TABLE customer_dispatches (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES customer_orders(id),
  dispatch_date TEXT NOT NULL, items_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Reporting helpers
CREATE TABLE report_sets (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('customer','city','product')), name TEXT NOT NULL, UNIQUE(kind,name));
CREATE TABLE report_set_items (set_id INTEGER NOT NULL REFERENCES report_sets(id), item_key TEXT NOT NULL, PRIMARY KEY (set_id,item_key));   -- customer: 'd:12' / 'c:5'; city, product: the id
CREATE TABLE saved_reports (id INTEGER PRIMARY KEY, name TEXT NOT NULL, spec_json TEXT NOT NULL, created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE name_aliases (kind TEXT NOT NULL, alias_key TEXT NOT NULL, target_type TEXT, target_id INTEGER NOT NULL, PRIMARY KEY (kind, alias_key));   -- remembers how old-report names were matched

-- Schemes for new orders (Step 1: price reduction and free goods; applied when the company dispatches)
CREATE TABLE schemes (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('discount','free')),
  active INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  types_json TEXT, parties_json TEXT,              -- NULL = everybody; else ["distributor","institution"] / ["d:3","c:7"]
  product_ids_json TEXT, group_ids_json TEXT,      -- products the scheme looks at; both NULL = all products
  min_qty REAL NOT NULL DEFAULT 0, min_amount_paise INTEGER NOT NULL DEFAULT 0,   -- needed in ONE dispatch (0 = no minimum)
  discount_mode TEXT CHECK (discount_mode IN ('per_unit','percent')), discount_value REAL,
  free_product_id INTEGER REFERENCES products(id), free_qty REAL, per_qty REAL,   -- free_qty of the free product for every per_qty bought (per_qty 0 = once per dispatch)
  note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A short reason on ledger lines that have no payment record (scheme credits and debits)
ALTER TABLE ledger_entries ADD COLUMN note TEXT;
