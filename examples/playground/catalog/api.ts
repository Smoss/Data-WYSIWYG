import { readFileSync } from "node:fs";
import { buildSchema, graphql, type GraphQLFieldResolver } from "graphql";
import products from "./data/products.json";
import tags from "./data/tags.json";
import stores from "./data/stores.json";
import manufacturers from "./data/manufacturers.json";
import locations from "./data/locations.json";
import transactions from "./data/transactions.json";
import sales from "./data/sales.json";

export const catalogData = {
  products,
  tags,
  stores,
  manufacturers,
  locations,
  transactions,
  sales,
};
export const catalogSchema = buildSchema(
  readFileSync(new URL("./schema.graphql", import.meta.url), "utf8"),
);
const find = <T extends { id: string }>(rows: T[], id: string) =>
  rows.find((row) => row.id === id);
const saleTotal = (sale: (typeof sales)[number]) =>
  (sale.quantity * sale.unitPriceCents) / 100;
// Relations resolve on demand, avoiding circular prebuilt JSON graphs.
const resolvers: Record<
  string,
  Record<string, GraphQLFieldResolver<Record<string, unknown>, unknown>>
> = {
  Query: {
    products: (_, { search, tagId, manufacturerId, active }) =>
      products.filter(
        (p) =>
          (!search ||
            `${p.name} ${p.sku}`
              .toLowerCase()
              .includes(String(search).toLowerCase())) &&
          (!tagId || p.tagIds.includes(tagId)) &&
          (!manufacturerId || p.manufacturerId === manufacturerId) &&
          (active == null || p.active === active),
      ),
    product: (_, { id }) => find(products, id),
    tags: () => tags,
    tag: (_, { id }) => find(tags, id),
    stores: () => stores,
    store: (_, { id }) => find(stores, id),
    manufacturers: () => manufacturers,
    manufacturer: (_, { id }) => find(manufacturers, id),
    locations: () => locations,
    location: (_, { id }) => find(locations, id),
    transactions: (_, { storeId }) =>
      transactions.filter((t) => !storeId || t.storeId === storeId),
    transaction: (_, { id }) => find(transactions, id),
    sales: (_, { storeId, productId, minTotal = 0 }) =>
      sales.filter(
        (s) =>
          (!storeId ||
            find(transactions, s.transactionId)?.storeId === storeId) &&
          (!productId || s.productId === productId) &&
          saleTotal(s) >= minTotal,
      ),
    sale: (_, { id }) => find(sales, id),
  },
  Product: {
    price: (p) => Number(p.priceCents) / 100,
    manufacturer: (p) => find(manufacturers, String(p.manufacturerId)),
    tags: (p) => tags.filter((t) => (p.tagIds as string[]).includes(t.id)),
    stores: (p) => stores.filter((s) => s.productIds.includes(String(p.id))),
    sales: (p) => sales.filter((s) => s.productId === p.id),
  },
  Tag: {
    products: (t) => products.filter((p) => p.tagIds.includes(String(t.id))),
  },
  Store: {
    location: (s) => find(locations, String(s.locationId)),
    products: (s) =>
      products.filter((p) => (s.productIds as string[]).includes(p.id)),
    transactions: (s) => transactions.filter((t) => t.storeId === s.id),
  },
  Manufacturer: {
    location: (m) => find(locations, String(m.locationId)),
    products: (m) => products.filter((p) => p.manufacturerId === m.id),
  },
  Location: {
    stores: (l) => stores.filter((s) => s.locationId === l.id),
    manufacturers: (l) => manufacturers.filter((m) => m.locationId === l.id),
  },
  Transaction: {
    store: (t) => find(stores, String(t.storeId)),
    sales: (t) => sales.filter((s) => s.transactionId === t.id),
    total: (t) =>
      sales
        .filter((s) => s.transactionId === t.id)
        .reduce((sum, s) => sum + s.quantity * s.unitPriceCents, 0) / 100,
  },
  Sale: {
    product: (s) => find(products, String(s.productId)),
    transaction: (s) => find(transactions, String(s.transactionId)),
    unitPrice: (s) => Number(s.unitPriceCents) / 100,
    total: (s) => (Number(s.quantity) * Number(s.unitPriceCents)) / 100,
  },
};
export async function executeCatalog(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Expected a GraphQL request object.");
  const { query, variables, operationName } = input as Record<string, unknown>;
  if (typeof query !== "string" || !query.trim())
    throw new Error("Expected GraphQL query text.");
  if (
    variables !== undefined &&
    (!variables || typeof variables !== "object" || Array.isArray(variables))
  )
    throw new Error("Variables must be an object.");
  if (operationName !== undefined && typeof operationName !== "string")
    throw new Error("Operation name must be a string.");
  return graphql({
    schema: catalogSchema,
    source: query,
    rootValue: {},
    variableValues: variables as Record<string, unknown> | undefined,
    operationName,
    fieldResolver: (source, args, context, info) => {
      const resolve = resolvers[info.parentType.name]?.[info.fieldName];
      return resolve
        ? resolve(source, args, context, info)
        : source[info.fieldName];
    },
  });
}
