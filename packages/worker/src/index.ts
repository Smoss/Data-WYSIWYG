import type { DataType, TableData } from "@data-wysiwyg/data";
import { DEFAULT_MAX_ROWS, type ImportFormat } from "@data-wysiwyg/data";
import type {
  DashboardDocument,
  Dataset,
  ExecutionOptions,
  Widget,
} from "@data-wysiwyg/document";
import { isFilterWidgetType } from "@data-wysiwyg/document";
import type {
  ExecutionResult,
  Request,
  RequestPayload,
  Response,
} from "./protocol.js";
export type { DatasetInfo, ExecutionResult } from "./protocol.js";
export type WorkerFactory = () => Worker;

// Controlled documents are immutable. Compare preparation inputs without scanning
// or serializing source cells; names and widget presentation do not affect frames.
function sameDatasets(previous: Dataset[], next: Dataset[]): boolean {
  return (
    previous.length === next.length &&
    previous.every((a, i) => {
      const b = next[i];
      return (
        a.id === b.id &&
        (a.kind === "source" && b.kind === "source"
          ? a.data === b.data
          : a.kind === "derived" &&
            b.kind === "derived" &&
            a.sourceId === b.sourceId &&
            a.steps === b.steps)
      );
    })
  );
}

function widgetQuery(widgets: Widget[]): string {
  return JSON.stringify(
    widgets.map((w) => ({
      id: w.id,
      type: w.type,
      datasetId: w.datasetId,
      x: w.x,
      y: w.y,
      aggregate: w.aggregate,
      sample: w.sample,
      filter: w.filter,
      // Filter titles appear in evaluation errors.
      title: isFilterWidgetType(w.type) ? w.title : undefined,
    })),
  );
}

export class EngineClient {
  private worker?: Worker;
  private execution = 0;
  private prepared?: {
    datasets: Dataset[];
    maxRows: number;
    query: string;
    result: ExecutionResult;
  };
  private next = 0;
  private pending = new Map<
    number,
    {
      kind: Request["kind"];
      resolve: (value: unknown) => void;
      reject: (e: Error) => void;
    }
  >();
  constructor(
    private factory: WorkerFactory = () =>
      new Worker(new URL("./runtime.js", import.meta.url), { type: "module" }),
  ) {}
  private getWorker(): Worker {
    if (!this.worker) {
      const worker = this.factory();
      this.worker = worker;
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        const p = this.pending.get(data.id);
        if (!p) return;
        this.pending.delete(data.id);
        if (data.ok) p.resolve(data.value);
        else p.reject(new Error(data.error));
      };
      worker.onerror = (event) => {
        this.cancel(new Error(event.message || "Worker failed to load"));
      };
    }
    return this.worker;
  }
  private request<T>(r: RequestPayload): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      try {
        const worker = this.getWorker();
        this.pending.set(id, {
          kind: r.kind,
          resolve: resolve as (v: unknown) => void,
          reject,
        });
        worker.postMessage({ ...r, id });
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  execute(
    document: DashboardDocument,
    options?: ExecutionOptions,
  ): Promise<ExecutionResult> {
    const execution = ++this.execution;
    const maxRows = options?.maxRows ?? DEFAULT_MAX_ROWS;
    const query = widgetQuery(document.widgets);
    const prepared = this.prepared;
    if (
      prepared &&
      prepared.maxRows === maxRows &&
      sameDatasets(prepared.datasets, document.datasets)
    ) {
      // Widget requests can be superseded without destroying prepared frames or
      // cancelling independent page reads. Late responses have no pending entry.
      for (const [id, pending] of this.pending) {
        if (pending.kind === "evaluate") {
          this.pending.delete(id);
          pending.reject(new DOMException("Operation cancelled", "AbortError"));
        }
      }
      if (prepared.query === query) return Promise.resolve(prepared.result);
      return this.request<ExecutionResult>({
        kind: "evaluate",
        widgets: document.widgets,
      }).then((result) => {
        const next = { ...result, datasets: prepared.result.datasets };
        if (this.prepared === prepared && this.execution === execution) {
          prepared.query = query;
          prepared.result = next;
        }
        return next;
      });
    }
    this.cancel();
    const revision = this.execution;
    return this.request<ExecutionResult>({
      kind: "execute",
      document,
      options,
    }).then((result) => {
      if (this.execution === revision)
        this.prepared = { datasets: document.datasets, maxRows, query, result };
      return result;
    });
  }
  import(
    text: string,
    format: ImportFormat,
    overrides?: Record<string, DataType>,
  ): Promise<TableData> {
    this.cancel();
    return this.request({ kind: "import", text, format, overrides });
  }
  page(datasetId: string, offset: number, limit = 100): Promise<TableData> {
    return this.request({ kind: "page", datasetId, offset, limit });
  }
  cancel(
    error: Error = new DOMException("Operation cancelled", "AbortError"),
  ): void {
    this.execution++;
    this.worker?.terminate();
    this.worker = undefined;
    this.prepared = undefined;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }
  dispose(): void {
    this.cancel();
  }
}

export { transformGraphQLResponse, transformJSONResponse } from "./transformation.js";
export type { TransformationOptions } from "./transformation.js";
