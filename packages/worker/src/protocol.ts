import type { Column, DataType, TableData } from "@data-wysiwyg/data";
import { type ImportFormat } from "@data-wysiwyg/data";
import type {
  DashboardDocument,
  ExecutionOptions,
  Widget,
  WidgetResult,
} from "@data-wysiwyg/document";
export interface DatasetInfo {
  columns: Column[];
  length: number;
  error?: string;
}
export interface ExecutionResult {
  datasets: Record<string, DatasetInfo>;
  widgets: Record<string, WidgetResult>;
}
export type Request = { id: number } & (
  | { kind: "execute"; document: DashboardDocument; options?: ExecutionOptions }
  | { kind: "evaluate"; widgets: Widget[] }
  | {
      kind: "import";
      text: string;
      format: ImportFormat;
      overrides?: Record<string, DataType>;
    }
  | { kind: "page"; datasetId: string; offset: number; limit: number }
);
export type Response =
  | { id: number; ok: true; value: ExecutionResult | TableData }
  | { id: number; ok: false; error: string };

// Distribute over the request union so each payload keeps its own fields.
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
export type RequestPayload = WithoutId<Request>;
