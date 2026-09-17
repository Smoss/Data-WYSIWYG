import { createWidget, type DashboardDocument } from "@data-wysiwyg/document";
import type { Column } from "@data-wysiwyg/data";
export const catalogSalesQuery = `query CatalogSales($storeId: ID, $minTotal: Float = 0) {
  sales(storeId: $storeId, minTotal: $minTotal) {
    id quantity unitPrice total
    product { name sku tags { name } manufacturer { name } }
    transaction {
      id occurredAt
      store { name location { city region } }
    }
  }
}`;
const columns: Column[] = [
  { id: "product", name: "Product", type: "string" },
  { id: "manufacturer", name: "Manufacturer", type: "string" },
  { id: "store", name: "Store", type: "string" },
  { id: "city", name: "City", type: "string" },
  { id: "region", name: "Region", type: "string" },
  { id: "tags", name: "Tags", type: "string" },
  { id: "quantity", name: "Quantity", type: "number" },
  { id: "unitPrice", name: "Unit price", type: "number" },
  { id: "revenue", name: "Revenue", type: "number" },
  { id: "date", name: "Date", type: "datetime" },
];
export const catalogTransformation = `// Flatten nested catalog relationships into a table.
const rows = response.data.sales;
return {
  columns: ${JSON.stringify(columns, null, 2)},
  rowIds: rows.map(sale => sale.id),
  values: {
    product: rows.map(sale => sale.product.name),
    manufacturer: rows.map(sale => sale.product.manufacturer.name),
    store: rows.map(sale => sale.transaction.store.name),
    city: rows.map(sale => sale.transaction.store.location.city),
    region: rows.map(sale => sale.transaction.store.location.region),
    tags: rows.map(sale => sale.product.tags.map(tag => tag.name).join(", ")),
    quantity: rows.map(sale => sale.quantity),
    unitPrice: rows.map(sale => sale.unitPrice),
    revenue: rows.map(sale => sale.total),
    date: rows.map(sale => sale.transaction.occurredAt)
  }
};`;
export function catalogDocument(): DashboardDocument {
  const id = "catalog-sales";
  const bar = createWidget("bar", id);
  Object.assign(bar, {
    title: "Revenue by manufacturer",
    x: "manufacturer",
    y: "revenue",
    aggregate: "sum",
    layout: { x: 0, y: 0, w: 8, h: 5 },
  });
  const kpi = createWidget("kpi", id);
  Object.assign(kpi, {
    title: "Catalog revenue (USD)",
    y: "revenue",
    aggregate: "sum",
    layout: { x: 8, y: 0, w: 4, h: 5 },
  });
  const table = createWidget("table", id);
  Object.assign(table, {
    title: "Individual sales",
    layout: { x: 0, y: 5, w: 12, h: 5 },
  });
  return {
    version: 1,
    datasets: [
      {
        id,
        name: "Catalog sales",
        kind: "source",
        data: {
          columns,
          values: Object.fromEntries(columns.map((c) => [c.id, []])),
          rowIds: [],
        },
        query: {
          kind: "graphql",
          connectionId: "product-catalog",
          query: catalogSalesQuery,
          variables: '{ "minTotal": 0 }',
          operationName: "CatalogSales",
          transformation: catalogTransformation,
        },
      },
    ],
    widgets: [bar, kpi, table],
  };
}
