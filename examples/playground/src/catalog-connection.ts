import catalogSchema from "../catalog/schema.graphql?raw";
import type { GraphQLConnector, GraphQLResponse } from "@data-wysiwyg/data";
import type { GraphQLConnection } from "@data-wysiwyg/react";
export const catalogConnector: GraphQLConnector = {
  async execute(request) {
    const response = await fetch("/api/catalog/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error(`Catalog request failed (${response.status}).`);
    return (await response.json()) as GraphQLResponse;
  },
};
export const catalogConnection: GraphQLConnection = {
  kind: "graphql",
  id: "product-catalog",
  name: "Product catalog · local GraphQL",
  connector: catalogConnector,
  assistant: {
    schema: catalogSchema,
    description:
      "Live fictional retail catalog. Transactions are completed checkouts; sales are individual line items. Monetary values are exposed in dollars. Query nested relationships and transform into flat rows.",
  },
};
