-- Product photos: small compressed pictures (resized in the browser to about 20 KB) kept in their own table
-- so product lists stay light. The app shows a placeholder when a product has no photo.
CREATE TABLE product_photos (
  product_id INTEGER PRIMARY KEY REFERENCES products(id),
  mime TEXT NOT NULL,
  data TEXT NOT NULL,                       -- base64 without the data: prefix
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
