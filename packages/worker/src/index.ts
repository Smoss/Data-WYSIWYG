import type { DataType, TableData } from "@data-wysiwyg/data";
import type {
  DashboardDocument,
  ExecutionOptions,
} from "@data-wysiwyg/document";
import type { Request, Response, ExecutionResult } from "./protocol.js";
export type { DatasetInfo, ExecutionResult } from "./protocol.js";
export type WorkerFactory = () => Worker;
export class EngineClient {
  private worker?: Worker;
  private next = 0;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (e: Error) => void }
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
  private request<T>(
    r:
      | Omit<Extract<Request, { kind: "execute" }>, "id">
      | Omit<Extract<Request, { kind: "import" }>, "id">
      | Omit<Extract<Request, { kind: "page" }>, "id">,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      try {
        const worker = this.getWorker();
        this.pending.set(id, {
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
    this.cancel();
    return this.request({ kind: "execute", document, options });
  }
  import(
    text: string,
    format: "csv" | "json",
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
    this.worker?.terminate();
    this.worker = undefined;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }
  dispose(): void {
    this.cancel();
  }
}
