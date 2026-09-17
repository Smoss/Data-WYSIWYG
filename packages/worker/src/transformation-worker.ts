import { evaluateTransformation } from "./transformation-runtime.js";
import type { TransformationOptions } from "./transformation-options.js";
self.onmessage = async ({
  data,
}: MessageEvent<{
  source: string;
  responseJSON: string;
  options: TransformationOptions;
}>) => {
  try {
    const result = await evaluateTransformation(
      data.source,
      data.responseJSON,
      data.options,
    );
    self.postMessage({ ok: true, result });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
