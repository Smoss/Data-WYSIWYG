export interface TransformationOptions {
  timeoutMs?: number;
  /** Total guest WebAssembly memory, including runtime overhead. Minimum 16 MiB. */
  memoryLimitBytes?: number;
}
export function transformationLimits(options: TransformationOptions = {}) {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const memoryLimitBytes = options.memoryLimitBytes ?? 64 * 1024 * 1024;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  )
    throw new Error(
      "Transformation timeout must be a positive integer below 2^31 milliseconds.",
    );
  if (
    !Number.isSafeInteger(memoryLimitBytes) ||
    memoryLimitBytes < 16 * 1024 * 1024 ||
    memoryLimitBytes > 2 ** 31
  )
    throw new Error("Transformation memory must be between 16 MiB and 2 GiB.");
  return { timeoutMs, memoryLimitBytes };
}
