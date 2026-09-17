import { expect, it } from "vitest";
import {
  catalogData,
  executeCatalog,
} from "../examples/playground/catalog/api.js";
import {
  catalogSalesQuery,
  catalogTransformation,
  catalogDocument,
} from "../examples/playground/src/catalog-document.js";
import { evaluateTransformation } from "../packages/worker/src/transformation-runtime.js";
import { transformationTable } from "../packages/worker/src/transformation-table.js";
import { executeDocument } from "@data-wysiwyg/document";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../packages/worker/package.json", import.meta.url),
);
it("all seven JSON collections have valid identities and relationships", () => {
  for (const rows of Object.values(catalogData))
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  for (const p of catalogData.products) {
    expect(
      catalogData.manufacturers.some((m) => m.id === p.manufacturerId),
    ).toBe(true);
    for (const tag of p.tagIds)
      expect(catalogData.tags.some((t) => t.id === tag)).toBe(true);
  }
  for (const s of catalogData.stores) {
    expect(catalogData.locations.some((l) => l.id === s.locationId)).toBe(true);
    for (const id of s.productIds)
      expect(catalogData.products.some((p) => p.id === id)).toBe(true);
  }
  for (const m of catalogData.manufacturers)
    expect(catalogData.locations.some((l) => l.id === m.locationId)).toBe(true);
  for (const t of catalogData.transactions)
    expect(catalogData.stores.some((s) => s.id === t.storeId)).toBe(true);
  for (const sale of catalogData.sales) {
    const txn = catalogData.transactions.find(
      (t) => t.id === sale.transactionId,
    )!;
    expect(txn).toBeDefined();
    expect(
      catalogData.stores.find((s) => s.id === txn.storeId)!.productIds,
    ).toContain(sale.productId);
    expect(sale.quantity).toBeGreaterThan(0);
  }
});
it("resolves nested relationships, aliases, fragments, variables and filters", async () => {
  const result = await executeCatalog({
    query: `query Example($id: ID!) { selected: product(id:$id) { ...Details manufacturer { location { city } products { id } } tags { products { id } } stores { location { region } } sales { transaction { store { name } } } } missing: product(id:"missing") { id } } fragment Details on Product { id name price }`,
    variables: { id: "prd-01" },
  });
  expect(result.errors).toBeUndefined();
  expect(result.data).toMatchObject({
    selected: {
      id: "prd-01",
      price: 28,
      manufacturer: { location: { city: "Seattle" } },
    },
    missing: null,
  });
  const filtered = await executeCatalog({
    query: catalogSalesQuery,
    variables: { storeId: "store-1", minTotal: 100 },
  });
  expect(filtered.errors).toBeUndefined();
  const rows = filtered.data!.sales as {
    total: number;
    transaction: { store: { name: string } };
  }[];
  expect(rows.length).toBeGreaterThan(0);
  expect(
    rows.every(
      (s) => s.total >= 100 && s.transaction.store.name.includes("SoHo"),
    ),
  ).toBe(true);
  const empty = await executeCatalog({
    query: catalogSalesQuery,
    variables: { minTotal: 100000 },
  });
  expect(empty.data).toEqual({ sales: [] });
  const products = await executeCatalog({
    query: '{ products(tagId:"tag-5", active:true, search:"tote") { name } }',
  });
  expect(products.data).toEqual({ products: [{ name: "Canvas Tote" }] });
});
it("returns GraphQL validation errors and exposes introspection", async () => {
  expect(
    (await executeCatalog({ query: "{ products { unknownField } }" }))
      .errors?.[0].message,
  ).toContain("unknownField");
  expect(
    (await executeCatalog({ query: 'mutation { deleteProduct(id:"prd-01") }' }))
      .errors?.length,
  ).toBeGreaterThan(0);
  expect(
    (await executeCatalog({ query: "{ __schema { queryType { name } } }" }))
      .data,
  ).toMatchObject({ __schema: { queryType: { name: "Query" } } });
  await expect(
    executeCatalog({ query: "{ products { id } }", variables: [] }),
  ).rejects.toThrow();
});
it("runs the real catalog response through saved code and dashboard evaluation", async () => {
  const response = await executeCatalog({
    query: catalogSalesQuery,
    variables: { minTotal: 0 },
  });
  expect(response.errors).toBeUndefined();
  const bytes = readFileSync(
    require.resolve("@jitl/quickjs-wasmfile-release-sync/wasm"),
  );
  const wasm = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const table = transformationTable(
    await evaluateTransformation(
      catalogTransformation,
      JSON.stringify(response),
      {},
      wasm,
    ),
  );
  expect(table.rowIds).toHaveLength(38);
  expect(
    table.values.revenue.reduce<number>((sum, n) => sum + Number(n), 0),
  ).toBe(3737);
  expect(table.values.manufacturer).toContain("Northline Goods");
  const doc = catalogDocument();
  if (doc.datasets[0].kind !== "source") throw Error();
  doc.datasets[0].data = table;
  expect(executeDocument(doc).errors).toEqual({});
});
