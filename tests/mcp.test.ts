import { expect, it } from "vitest";
import type { MCPResponse } from "@data-wysiwyg/data";
import { mcpRequest, mcpResponseJSON } from "../packages/react/src/mcp.js";
import { mcpDefinition } from "./fixtures/mcp.js";
it("forwards the tool and parsed arguments", () => {
  expect(
    mcpRequest({
      ...mcpDefinition,
      arguments: '{"filter":{"active":true},"limit":10}',
    }),
  ).toEqual({
    name: "sales",
    arguments: { filter: { active: true }, limit: 10 },
  });
});
it.each(["{", "[]", "null", '{"n":1e999}'])(
  "rejects invalid arguments %s",
  (argumentsText) => {
    expect(() =>
      mcpRequest({ ...mcpDefinition, arguments: argumentsText }),
    ).toThrow();
  },
);
it("requires a tool name", () => {
  expect(() => mcpRequest({ ...mcpDefinition, tool: " " })).toThrow(
    /tool name/,
  );
});
it("preserves the full result for user-defined transformation", () => {
  const response: MCPResponse = {
    content: [
      { type: "text", text: '{"sales":[]}' },
      { type: "resource_link", uri: "https://example.com/data", name: "data" },
    ],
    structuredContent: { sales: [] },
    _meta: { source: "fixture" },
  };
  expect(JSON.parse(mcpResponseJSON(response))).toEqual(response);
  expect(JSON.parse(mcpResponseJSON({ content: [] }))).toEqual({ content: [] });
});
it("rejects tool errors and malformed or non-JSON responses", () => {
  expect(() =>
    mcpResponseJSON({
      content: [{ type: "text", text: "Denied" }],
      isError: true,
    }),
  ).toThrow("MCP tool failed: Denied");
  for (const response of [
    null,
    [],
    {},
    { content: {} },
    { content: [null] },
    { content: [{ text: "missing type" }] },
    { content: [], isError: "yes" },
    { content: [], structuredContent: { n: NaN } },
  ]) {
    expect(() => mcpResponseJSON(response as MCPResponse)).toThrow();
  }
});
