import { DataFrame, importData } from "@data-wysiwyg/data";
import {
  evaluateWidget,
  executeDocument,
  widgetError,
  type Widget,
} from "@data-wysiwyg/document";
import type { ExecutionResult, Request, Response } from "./protocol.js";
let frames = new Map<string, DataFrame>();
let datasets: ExecutionResult["datasets"] = {};
let errors: Record<string, string> = {};
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<Request>) => void;
  postMessage: (response: Response) => void;
};
function prepare(request: Extract<Request, { kind: "execute" }>): void {
  const out = executeDocument(request.document, request.options);
  frames = out.frames;
  errors = out.errors;
  datasets = Object.fromEntries(
    request.document.datasets.map((ds) => {
      const frame = frames.get(ds.id);
      return [
        ds.id,
        {
          columns: frame ? [...frame.columns] : [],
          length: frame?.length ?? 0,
          error: errors[ds.id],
        },
      ];
    }),
  );
}
function evaluate(widgets: Widget[]): ExecutionResult {
  return {
    datasets,
    widgets: Object.fromEntries(
      widgets.map((widget) => {
        const frame = frames.get(widget.datasetId);
        return [
          widget.id,
          frame
            ? evaluateWidget(frame, widget, widgets)
            : widgetError(errors[widget.datasetId] ?? "Choose a dataset"),
        ];
      }),
    ),
  };
}
function page(request: Extract<Request, { kind: "page" }>) {
  const frame = frames.get(request.datasetId);
  if (!frame) throw new Error("Dataset not available");
  return frame.page(request.offset, request.limit);
}
function handle(
  request: Request,
): ExecutionResult | ReturnType<DataFrame["toJSON"]> {
  switch (request.kind) {
    case "import":
      return importData(
        request.text,
        request.format,
        request.overrides,
      ).toJSON();
    case "page":
      return page(request);
    case "execute":
      prepare(request);
      return evaluate(request.document.widgets);
    case "evaluate":
      return evaluate(request.widgets);
  }
}
scope.onmessage = ({ data: request }) => {
  try {
    scope.postMessage({ id: request.id, ok: true, value: handle(request) });
  } catch (error) {
    scope.postMessage({
      id: request.id,
      ok: false,
      error: (error as Error).message,
    });
  }
};
