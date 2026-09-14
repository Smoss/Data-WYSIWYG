-- Shared GraphQL fixtures are mounted read-only at /fixtures. Rerunnable and atomic.

BEGIN;

CREATE SCHEMA IF NOT EXISTS catalog;

CREATE TABLE IF NOT EXISTS catalog.fixtures (
  collection text PRIMARY KEY,
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'array')
);

INSERT INTO catalog.fixtures VALUES ('locations', pg_read_file('/fixtures/locations.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.locations AS SELECT
  (row->>'id')::text AS id,
  (row->>'name')::text AS name,
  (row->>'city')::text AS city,
  (row->>'region')::text AS region,
  (row->>'country')::text AS country
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'locations';

INSERT INTO catalog.fixtures VALUES ('manufacturers', pg_read_file('/fixtures/manufacturers.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.manufacturers AS SELECT
  (row->>'id')::text AS id,
  (row->>'name')::text AS name,
  (row->>'website')::text AS website,
  (row->>'locationId')::text AS location_id
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'manufacturers';

INSERT INTO catalog.fixtures VALUES ('tags', pg_read_file('/fixtures/tags.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.tags AS SELECT
  (row->>'id')::text AS id,
  (row->>'name')::text AS name,
  (row->>'color')::text AS color
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'tags';

INSERT INTO catalog.fixtures VALUES ('products', pg_read_file('/fixtures/products.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.products AS SELECT
  (row->>'id')::text AS id,
  (row->>'name')::text AS name,
  (row->>'sku')::text AS sku,
  (row->>'description')::text AS description,
  (row->>'priceCents')::integer AS price_cents,
  (row->>'active')::boolean AS active,
  (row->>'manufacturerId')::text AS manufacturer_id,
  (row->>'priceCents')::numeric / 100 AS price
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'products';

INSERT INTO catalog.fixtures VALUES ('stores', pg_read_file('/fixtures/stores.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.stores AS SELECT
  (row->>'id')::text AS id,
  (row->>'name')::text AS name,
  (row->>'locationId')::text AS location_id
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'stores';

INSERT INTO catalog.fixtures VALUES ('transactions', pg_read_file('/fixtures/transactions.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.transactions AS SELECT
  (row->>'id')::text AS id,
  (row->>'storeId')::text AS store_id,
  (row->>'occurredAt')::timestamptz AS occurred_at,
  (row->>'paymentMethod')::text AS payment_method,
  (row->>'currency')::text AS currency
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'transactions';

INSERT INTO catalog.fixtures VALUES ('sales', pg_read_file('/fixtures/sales.json')::jsonb) ON CONFLICT (collection) DO UPDATE SET data = EXCLUDED.data;

CREATE OR REPLACE VIEW catalog.sales AS SELECT
  (row->>'id')::text AS id,
  (row->>'productId')::text AS product_id,
  (row->>'transactionId')::text AS transaction_id,
  (row->>'quantity')::integer AS quantity,
  (row->>'unitPriceCents')::integer AS unit_price_cents,
  (row->>'unitPriceCents')::numeric / 100 AS unit_price,
  (row->>'quantity')::integer * (row->>'unitPriceCents')::numeric / 100 AS total
FROM catalog.fixtures, jsonb_array_elements(data) AS row WHERE collection = 'sales';

CREATE OR REPLACE VIEW catalog.product_tags AS SELECT row->>'id' AS product_id, member AS tag_id, (row->>'id') || ':' || member AS id FROM catalog.fixtures, jsonb_array_elements(data) AS row, jsonb_array_elements_text(row->'tagIds') AS member WHERE collection = 'products';

CREATE OR REPLACE VIEW catalog.store_products AS SELECT row->>'id' AS store_id, member AS product_id, (row->>'id') || ':' || member AS id FROM catalog.fixtures, jsonb_array_elements(data) AS row, jsonb_array_elements_text(row->'productIds') AS member WHERE collection = 'stores';

DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'cube_reader') THEN CREATE ROLE cube_reader LOGIN PASSWORD 'catalog-local-reader'; END IF; END $$;

GRANT USAGE ON SCHEMA catalog TO cube_reader;

GRANT SELECT ON ALL TABLES IN SCHEMA catalog TO cube_reader;

COMMIT;
