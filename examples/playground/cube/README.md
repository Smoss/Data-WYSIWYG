# Catalog Cube demo

A real Cube Core REST API over PostgreSQL, using the same seven JSON files as
`../catalog/api.ts`. PostgreSQL imports `../catalog/data/*.json` directly; there
is no second fixture copy. SQL views provide typed columns and bridge relations
for product tags and store assortment. Cube models expose all seven collections
plus `product_tags` and `store_products`.

From the repository root, with Docker running:

```sh
pnpm dev:cube
pnpm test:cube
```

Cube's playground is at http://127.0.0.1:4000 and the REST API base is
`http://127.0.0.1:4000/cubejs-api/v1`. The first start downloads images; the first
query compiles the model. `pnpm test:cube` verifies metadata, collection counts,
revenue parity with GraphQL, store joins, daily grouping, filters, and empty results.

Example query:

```sh
curl --fail-with-body http://127.0.0.1:4000/cubejs-api/v1/load \
  -H 'Content-Type: application/json' \
  -d '{"query":{"measures":["sales.revenue","sales.units"],"dimensions":["stores.name"],"timeDimensions":[{"dimension":"transactions.occurred_at","granularity":"day"}],"timezone":"UTC"}}'
```

`GET /cubejs-api/v1/meta` exposes measures, dimensions, types, and titles for the
future visual query builder. Revenue sums historical sale price × quantity in USD,
matching GraphQL; it does not use current product prices. `sales.count` counts sale
lines, `sales.units` sums quantities, and `sales.transaction_count` counts distinct
checkouts represented in sales. `transactions.count` includes every checkout.
Money stays in integer cents in fixtures and converts to PostgreSQL numeric dollars.
Tag groups overlap: revenue grouped by tag is not additive across tags.

After editing fixtures:

```sh
pnpm seed:cube
# Clear Cube's query cache immediately after reseeding:
docker compose -f examples/playground/cube/compose.yml restart cube
```

Reseeding is atomic and repeatable, and only updates this demo's catalog data.
Restart the GraphQL example server too to reload its imported JSON fixtures.
`pnpm stop:cube` stops the demo and keeps its named database volume.

This is a local development service: only Cube port 4000 is published, bound to
loopback; PostgreSQL is internal. Cube uses a read-only database role. Development
mode skips API authentication, and the checked-in passwords are local demo values.
The existing dashboard server and editor continue to run with `pnpm dev` separately.
This provides the Cube data service; the dedicated visual connection editor is
not wired into Data WYSIWYG yet.

Model and runtime reference: [Cube Core setup](https://docs.cube.dev/cube-core/getting-started/create-a-project)
and [Cube joins](https://docs.cube.dev/docs/data-modeling/joins).
