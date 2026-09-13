import { Kind, parse } from "graphql";
import type {
  GraphQLRequest,
  GraphQLResponse,
  JSONValue,
} from "@data-wysiwyg/data";
import type { GraphQLDatasetQuery } from "@data-wysiwyg/document";

export const GRAPHQL_STARTER = `// response is the full GraphQL response. Return TableData.
// Adapt the collection and fields to your query. Keep column IDs stable.
const rows = response.data.sales;
return {
  columns: [
    { id: "region", name: "Region", type: "string" },
    { id: "revenue", name: "Revenue", type: "number" }
  ],
  rowIds: rows.map(row => String(row.id)),
  values: {
    region: rows.map(row => row.region),
    revenue: rows.map(row => row.revenue)
  }
};`;

export function graphqlRequest(
  definition: GraphQLDatasetQuery,
): GraphQLRequest {
  let variables: unknown;
  try {
    variables = JSON.parse(definition.variables);
  } catch {
    throw new Error("Variables must be valid JSON.");
  }
  if (!variables || typeof variables !== "object" || Array.isArray(variables))
    throw new Error("Variables must be a JSON object.");
  const document = parse(definition.query);
  const operations = document.definitions.filter(
    (d) => d.kind === Kind.OPERATION_DEFINITION,
  );
  if (
    document.definitions.some(
      (d) =>
        d.kind !== Kind.OPERATION_DEFINITION &&
        d.kind !== Kind.FRAGMENT_DEFINITION,
    )
  )
    throw new Error("Only executable GraphQL documents are supported.");
  const names = operations.map((o) => o.name?.value);
  if (
    new Set(names).size !== names.length ||
    (operations.length > 1 && names.includes(undefined))
  )
    throw new Error("GraphQL operations must have unique names.");
  const operationName = definition.operationName?.trim() || undefined;
  const selected = operationName
    ? operations.find((o) => o.name?.value === operationName)
    : operations.length === 1
      ? operations[0]
      : undefined;
  if (!selected)
    throw new Error("Select a query operation using Operation name.");
  if (selected.operation !== "query")
    throw new Error("Only GraphQL query operations are allowed.");
  // Parsing JSON can produce Infinity from exponent overflow; reject it too.
  assertJSON(variables);
  return {
    query: definition.query,
    variables: variables as Record<string, JSONValue>,
    ...(operationName ? { operationName } : {}),
  };
}
function assertJSON(value: unknown, ancestors = new Set<object>()): void {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return;
  if (!value || typeof value !== "object" || ancestors.has(value))
    throw new Error("Response and variables must contain only JSON values.");
  if (
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== Array.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    throw new Error("Expected plain JSON values.");
  ancestors.add(value);
  if (Object.getOwnPropertySymbols(value).length)
    throw new Error("Expected plain JSON values.");
  for (const [key, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (Array.isArray(value) && key === "length") continue;
    if (!("value" in descriptor))
      throw new Error("Expected plain JSON values.");
    assertJSON(descriptor.value, ancestors);
  }
  ancestors.delete(value);
}
export function graphqlResponseJSON(response: GraphQLResponse): string {
  assertJSON(response);
  if (!response || Array.isArray(response) || typeof response !== "object")
    throw new Error("Malformed GraphQL response.");
  if (response.errors !== undefined) {
    if (
      !Array.isArray(response.errors) ||
      response.errors.some((e) => !e || typeof e.message !== "string")
    )
      throw new Error("Malformed GraphQL errors.");
    if (response.errors.length)
      throw new Error(
        `GraphQL: ${response.errors.map((e) => e.message).join("; ")}`,
      );
  }
  if (
    !("data" in response) ||
    (response.data !== null &&
      (typeof response.data !== "object" || Array.isArray(response.data)))
  )
    throw new Error(
      "Malformed GraphQL response: expected data object or null.",
    );
  if (
    response.extensions !== undefined &&
    (!response.extensions ||
      typeof response.extensions !== "object" ||
      Array.isArray(response.extensions))
  )
    throw new Error("Malformed GraphQL extensions.");
  return JSON.stringify(response);
}
