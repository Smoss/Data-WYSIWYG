import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { evaluateTransformation } from "../packages/worker/src/transformation-runtime.js";
const require = createRequire(
  new URL("../packages/worker/package.json", import.meta.url),
);
const bytes = readFileSync(
  require.resolve("@jitl/quickjs-wasmfile-release-sync/wasm"),
);
const wasm = bytes.buffer.slice(
  bytes.byteOffset,
  bytes.byteOffset + bytes.byteLength,
) as ArrayBuffer;
const run = (
  code: string,
  timeoutMs = 1000,
  memoryLimitBytes = 64 * 1024 * 1024,
) =>
  evaluateTransformation(
    code,
    '{"data":{"value":42}}',
    { timeoutMs, memoryLimitBytes },
    wasm,
  );
it("returns copied JSON without host capabilities", async () => {
  expect(
    await run(
      "return {value: response.data.value, globals: [typeof fetch, typeof window, typeof self, typeof process, typeof XMLHttpRequest]};",
    ),
  ).toEqual({
    value: 42,
    globals: ["undefined", "undefined", "undefined", "undefined", "undefined"],
  });
  expect(await run("response.data.value = 1; return response;")).toEqual({
    data: { value: 1 },
  });
  expect(await run("return response.data.value;")).toBe(42);
});
it.each([
  "return Promise.resolve({});",
  'return import("https://example.com/module.js");',
  "return {x: undefined};",
  "return {x: NaN};",
  "return {x: 1n};",
  "return () => 1;",
  "const x = {}; x.self = x; return x;",
  "return new Date();",
  "return {get x() {return 1}};",
  "return [,,];",
  "return {",
])("rejects invalid or asynchronous output: %s", async (code) => {
  await expect(run(code)).rejects.toThrow();
});
it("interrupts loops and runs successfully afterwards", async () => {
  await expect(run("while (true) {}", 20)).rejects.toThrow(/timed out/);
  expect(await run("return 7;")).toBe(7);
});
it("bounds guest memory and recovers after exhaustion", async () => {
  await expect(
    run(
      "const allocations = []; while (true) allocations.push(new Uint8Array(1024 * 1024));",
      2000,
      16 * 1024 * 1024,
    ),
  ).rejects.toThrow();
  expect(await run("return 9;")).toBe(9);
});

it("rejects guest outputs that cannot be valid TableData", async () => {
  const { transformationTable } =
    await import("../packages/worker/src/transformation-table.js");
  for (const value of [
    { columns: [], rowIds: [1], values: {} },
    {
      columns: [{ id: "x", name: "X", type: "string" }],
      rowIds: ["1"],
      values: { x: [{}] },
    },
    { columns: [], rowIds: ["1", "1"], values: {} },
    { columns: [], rowIds: [], values: { extra: [] } },
    {
      columns: [{ id: "x", name: "X", type: "number" }],
      rowIds: ["1"],
      values: { x: [Infinity] },
    },
  ])
    expect(() => transformationTable(value)).toThrow();
  expect(
    transformationTable({
      columns: [{ id: "x", name: "X", type: "number" }],
      rowIds: [],
      values: { x: [] },
    }),
  ).toEqual({
    columns: [{ id: "x", name: "X", type: "number" }],
    rowIds: [],
    values: { x: [] },
  });
});
