import { expect, it } from "vitest";
import {
  graphqlRequest,
  graphqlResponseJSON,
  GRAPHQL_STARTER,
} from "../packages/react/src/graphql.js";
import type { GraphQLDatasetQuery } from "@data-wysiwyg/document";
import type { GraphQLResponse } from "@data-wysiwyg/data";
export const definition: GraphQLDatasetQuery = {
  kind: "graphql",
  connectionId: "gql",
  query: "query Sales { sales { id region revenue } }",
  variables: "{}",
  transformation: GRAPHQL_STARTER,
};
it("selects named operations and forwards variables", () => {
  expect(
    graphqlRequest({
      ...definition,
      query: "query A {a} query B($n: Int) {b(n:$n)}",
      operationName: "B",
      variables: '{"n":3}',
    }),
  ).toEqual({
    query: "query A {a} query B($n: Int) {b(n:$n)}",
    operationName: "B",
    variables: { n: 3 },
  });
  expect(
    graphqlRequest({ ...definition, query: "{sales {id}}" }).operationName,
  ).toBeUndefined();
});
it.each([
  { query: "mutation {remove}" },
  { query: "subscription {changed}" },
  { query: "query A {a} query B {b}" },
  { query: "query A {a}", operationName: "B" },
  { query: "query A {a} query A {b}", operationName: "A" },
  { query: "type Foo {id: ID}" },
  { query: "{" },
  { variables: "[" },
  { variables: "[]" },
  { variables: "null" },
  { variables: '{"n":1e999}' },
])("rejects invalid requests: %j", (patch) =>
  expect(() => graphqlRequest({ ...definition, ...patch })).toThrow(),
);
it("rejects GraphQL errors, malformed envelopes and non-JSON values", () => {
  const bad: unknown[] = [
    null,
    [],
    {},
    { data: [] },
    { data: undefined },
    { data: {}, errors: "error" },
    { data: {}, errors: [{ message: "Denied" }] },
    { data: { n: NaN } },
    { data: {}, extensions: [] },
  ];
  for (const response of bad)
    expect(() => graphqlResponseJSON(response as GraphQLResponse)).toThrow();
  expect(graphqlResponseJSON({ data: null })).toBe('{"data":null}');
  expect(graphqlResponseJSON({ data: { rows: [] }, errors: [] })).toContain(
    "rows",
  );
});
