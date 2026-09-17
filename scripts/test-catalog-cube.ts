/** Integration smoke test against the real local Cube REST API. Run pnpm dev:cube first. */
import assert from "node:assert/strict";
import {
  catalogData,
  executeCatalog,
} from "../examples/playground/catalog/api.js";

const base =
  process.env.CATALOG_CUBE_URL ?? "http://127.0.0.1:4000/cubejs-api/v1";
async function request(path: string, body?: unknown) {
  const deadline = Date.now() + 120_000;
  while (true) {
    const response = await fetch(`${base}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json();
    if (result.error === "Continue wait" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      continue;
    }
    assert.ok(response.ok && !result.error, JSON.stringify(result));
    return result;
  }
}
const meta = await request("meta");
for (const name of [
  ...Object.keys(catalogData),
  "product_tags",
  "store_products",
])
  assert.ok(
    meta.cubes.some((cube: { name: string }) => cube.name === name),
    `Missing ${name}`,
  );

async function load(query: Record<string, unknown>) {
  return (await request("load", { query })).data as Record<
    string,
    string | number
  >[];
}
for (const [name, rows] of Object.entries(catalogData)) {
  const result = await load({ measures: [`${name}.count`] });
  assert.equal(
    Number(result[0][`${name}.count`]),
    rows.length,
    `${name} count`,
  );
}
const graphql = await executeCatalog({
  query: "{ transactions { id total store { name } } }",
});
assert.equal(graphql.errors, undefined);
const transactions = graphql.data!.transactions as {
  id: string;
  total: number;
  store: { name: string };
}[];
const expectedTotal =
  transactions.reduce((sum, row) => sum + Math.round(row.total * 100), 0) / 100;
const totals = await load({
  measures: ["sales.revenue", "sales.units", "sales.transaction_count"],
});
assert.equal(Number(totals[0]["sales.revenue"]), expectedTotal);
assert.equal(
  Number(totals[0]["sales.units"]),
  catalogData.sales.reduce((sum, row) => sum + row.quantity, 0),
);
assert.equal(Number(totals[0]["sales.transaction_count"]), transactions.length);
const byStore = await load({
  measures: ["sales.revenue"],
  dimensions: ["stores.name"],
});
for (const row of byStore) {
  const expected =
    transactions
      .filter((t) => t.store.name === row["stores.name"])
      .reduce((sum, t) => sum + Math.round(t.total * 100), 0) / 100;
  assert.equal(Number(row["sales.revenue"]), expected);
}
assert.equal(byStore.length, catalogData.stores.length);
const daily = await load({
  measures: ["sales.revenue"],
  timeDimensions: [
    { dimension: "transactions.occurred_at", granularity: "day" },
  ],
  timezone: "UTC",
});
assert.equal(
  daily.length,
  new Set(catalogData.transactions.map((t) => t.occurredAt.slice(0, 10))).size,
);
assert.equal(
  daily.reduce(
    (sum, row) => sum + Math.round(Number(row["sales.revenue"]) * 100),
    0,
  ) / 100,
  expectedTotal,
);
const filtered = await load({
  measures: ["sales.revenue"],
  filters: [
    {
      member: "products.id",
      operator: "equals",
      values: [catalogData.products[0].id],
    },
  ],
});
assert.equal(
  Number(filtered[0]["sales.revenue"]),
  catalogData.sales
    .filter((s) => s.productId === catalogData.products[0].id)
    .reduce((sum, s) => sum + s.quantity * s.unitPriceCents, 0) / 100,
);
const empty = await load({
  dimensions: ["products.name"],
  filters: [
    { member: "products.id", operator: "equals", values: ["missing-product"] },
  ],
});
assert.deepEqual(empty, []);
const byTag = await load({
  measures: ["sales.revenue"],
  dimensions: ["tags.id"],
});
assert.equal(byTag.length, catalogData.tags.length);
for (const row of byTag) {
  const productIds = new Set(
    catalogData.products
      .filter((p) => p.tagIds.includes(String(row["tags.id"])))
      .map((p) => p.id),
  );
  const expected =
    catalogData.sales
      .filter((sale) => productIds.has(sale.productId))
      .reduce((sum, sale) => sum + sale.quantity * sale.unitPriceCents, 0) /
    100;
  assert.equal(Number(row["sales.revenue"]), expected, `Tag ${row["tags.id"]}`);
}
for (const [name, expected] of [
  [
    "product_tags",
    catalogData.products.reduce((sum, p) => sum + p.tagIds.length, 0),
  ],
  [
    "store_products",
    catalogData.stores.reduce((sum, s) => sum + s.productIds.length, 0),
  ],
] as const) {
  const rows = await load({ measures: [`${name}.count`] });
  assert.equal(Number(rows[0][`${name}.count`]), expected);
}
console.log(
  `Cube matches GraphQL: ${transactions.length} transactions, $${expectedTotal.toFixed(2)} revenue; counts, joins, dates, filters, and empty results passed.`,
);
