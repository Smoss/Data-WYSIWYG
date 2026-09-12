import { DataFrame, importData } from "@data-wysiwyg/data";
import { executeDocument, evaluateWidget } from "@data-wysiwyg/document";
import type { Request, Response, ExecutionResult } from "./protocol.js";
let frames = new Map<string, DataFrame>();
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<Request>) => void;
  postMessage: (response: Response) => void;
};
scope.onmessage = ({ data: r }) => {
  try {
    let value: ExecutionResult | ReturnType<DataFrame["toJSON"]>;
    if (r.kind === "import")
      value = importData(r.text, r.format, r.overrides).toJSON();
    else if (r.kind === "page") {
      const f = frames.get(r.datasetId);
      if (!f) throw new Error("Dataset not available");
      value = f.page(r.offset, r.limit);
    } else {
      const out = executeDocument(r.document, r.options);
      frames = out.frames;
      value = {
        datasets: Object.fromEntries(
          r.document.datasets.map((ds) => {
            const f = frames.get(ds.id);
            return [
              ds.id,
              {
                columns: f ? [...f.columns] : [],
                length: f?.length ?? 0,
                error: out.errors[ds.id],
              },
            ];
          }),
        ),
        widgets: Object.fromEntries(
          r.document.widgets.map((w) => [
            w.id,
            frames.has(w.datasetId)
              ? evaluateWidget(frames.get(w.datasetId)!, w, r.document.widgets)
              : {
                  rows: [],
                  columns: [],
                  total: 0,
                  sampled: false,
                  error: out.errors[w.datasetId] ?? "Choose a dataset",
                },
          ]),
        ),
      };
    }
    scope.postMessage({ id: r.id, ok: true, value });
  } catch (e) {
    scope.postMessage({ id: r.id, ok: false, error: (e as Error).message });
  }
};
