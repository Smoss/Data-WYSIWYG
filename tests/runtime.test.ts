import { afterEach, expect, it, vi } from "vitest";
import { DataFrame } from "@data-wysiwyg/data";
import * as document from "@data-wysiwyg/document";
import type {
  Request,
  Response,
  ExecutionResult,
} from "../packages/worker/src/protocol";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("reevaluates filters against prepared frames, preserves errors, and pages the unfiltered dataset", async () => {
  const execute = vi.spyOn(document, "executeDocument");
  const postMessage = vi.fn();
  vi.stubGlobal("postMessage", postMessage);
  vi.stubGlobal("onmessage", undefined);
  await import("../packages/worker/src/runtime");
  let id = 0;
  function request(
    message:
      | Omit<Extract<Request, { kind: "execute" }>, "id">
      | Omit<Extract<Request, { kind: "evaluate" }>, "id">
      | Omit<Extract<Request, { kind: "page" }>, "id">,
  ) {
    (
      globalThis as unknown as { onmessage: (event: { data: Request }) => void }
    ).onmessage({ data: { ...message, id: ++id } });
    const response = postMessage.mock.lastCall![0] as Response;
    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error(response.error);
    return response.value;
  }
  const source = document.createSource(
    "Source",
    DataFrame.fromRecords([{ v: 1 }, { v: 3 }]).toJSON(),
  );
  const metric = {
    ...document.createWidget("kpi", source.id),
    y: "c0",
    aggregate: "sum" as const,
  };
  const invalid = {
    id: "bad",
    name: "Bad",
    kind: "derived" as const,
    sourceId: "missing",
    steps: [],
  };
  const doc = {
    ...document.createDocument(),
    datasets: [source, invalid],
    widgets: [metric],
  };
  const first = request({ kind: "execute", document: doc }) as ExecutionResult;
  expect(first.widgets[metric.id].rows).toEqual([{ x: null, y: 4 }]);
  const filter = {
    ...document.createWidget("range-filter", source.id),
    filter: { column: "c0", min: 2 },
  };
  const badWidget = document.createWidget("table", invalid.id);
  const next = request({
    kind: "evaluate",
    widgets: [metric, filter, badWidget],
  }) as ExecutionResult;
  expect(next.widgets[metric.id].rows).toEqual([{ x: null, y: 3 }]);
  expect(next.widgets[badWidget.id].error).toContain("Unknown dataset");
  expect(next.datasets[invalid.id].error).toBe(
    first.datasets[invalid.id].error,
  );
  expect(execute).toHaveBeenCalledTimes(1);
  expect(
    request({ kind: "page", datasetId: source.id, offset: 0, limit: 10 }),
  ).toMatchObject({ values: { c0: [1, 3] } });
  const edited = document.editSourceCell(doc, source.id, "r0", "c0", 10);
  const regenerated = request({
    kind: "execute",
    document: edited,
  }) as ExecutionResult;
  expect(regenerated.widgets[metric.id].rows).toEqual([{ x: null, y: 13 }]);
  expect(execute).toHaveBeenCalledTimes(2);
});
