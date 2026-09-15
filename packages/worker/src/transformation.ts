import { transformationTable } from "./transformation-table.js";
import { type TableData } from "@data-wysiwyg/data";
import {
  transformationLimits,
  type TransformationOptions,
} from "./transformation-options.js";
export type { TransformationOptions } from "./transformation-options.js";

/** Every invocation uses a disposable worker and a fresh, bounded guest. */
export function transformJSONResponse(
  source: string,
  responseJSON: string,
  options: TransformationOptions = {},
): Promise<TableData> {
  const limits = transformationLimits(options);
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./transformation-worker.js", import.meta.url),
      { type: "module" },
    );
    const finish = (error?: Error, result?: TableData) => {
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error);
      else resolve(result!);
    };
    // Includes worker and WASM startup, ensuring load failures cannot hang a run.
    const timer = setTimeout(
      () =>
        finish(
          new Error(`Transformation timed out after ${limits.timeoutMs} ms.`),
        ),
      limits.timeoutMs,
    );
    worker.onerror = (event) =>
      finish(
        new Error(event.message || "Transformation worker failed to load."),
      );
    worker.onmessageerror = () =>
      finish(new Error("Invalid transformation worker response."));
    worker.onmessage = ({ data }) => {
      if (!data.ok) return finish(new Error(data.error));
      try {
        finish(undefined, transformationTable(data.result));
      } catch (error) {
        finish(
          new Error(
            `Invalid TableData: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      }
    };
    try {
      worker.postMessage({ source, responseJSON, options: limits });
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Backward-compatible name for the shared JSON transformation runtime. */
export const transformGraphQLResponse = transformJSONResponse;
