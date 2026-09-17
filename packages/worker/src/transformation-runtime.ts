import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
} from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import {
  transformationLimits,
  type TransformationOptions,
} from "./transformation-options.js";

/** Invoked only in the dedicated worker (or directly by runtime tests). */
export async function evaluateTransformation(
  source: string,
  responseJSON: string,
  options: TransformationOptions = {},
  wasmBinary?: ArrayBuffer,
): Promise<unknown> {
  const { timeoutMs, memoryLimitBytes } = transformationLimits(options);
  const memory = new WebAssembly.Memory({
    initial: 256,
    maximum: Math.floor(memoryLimitBytes / 65536),
  });
  const module = await newQuickJSWASMModuleFromVariant(
    newVariant(variant, {
      wasmMemory: memory,
      ...(wasmBinary
        ? { wasmBinary }
        : {
            wasmLocation: new URL("./transformation.wasm", import.meta.url)
              .href,
          }),
    }),
  );
  // Fail closed if a future dependency stops using the supplied bounded memory.
  if (module.getWasmMemory() !== memory)
    throw new Error("Transformation memory isolation unavailable.");
  const runtime = module.newRuntime();
  const deadline = Date.now() + timeoutMs;
  runtime.setMemoryLimit(memoryLimitBytes);
  runtime.setMaxStackSize(512 * 1024);
  runtime.setInterruptHandler(() => Date.now() >= deadline);
  const context = runtime.newContext();
  try {
    // Capture serialization primitives before running user code. Validation and
    // serialization run inside the guest under the same resource limits.
    const serialize = context.unwrapResult(
      context.evalCode(
        `(() => {
      const stringify = JSON.stringify;
      const descriptors = Object.getOwnPropertyDescriptors;
      const symbols = Object.getOwnPropertySymbols;
      const prototype = Object.getPrototypeOf;
      const plain = Object.prototype, array = Array.prototype;
      const isArray = Array.isArray, finite = Number.isFinite;
      return (value) => {
        const seen = new Set();
        function check(v) {
          if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
          if (typeof v === 'number' && finite(v)) return;
          if (typeof v !== 'object') throw Error('Transformation must return JSON-compatible TableData.');
          if (prototype(v) !== plain && prototype(v) !== array && prototype(v) !== null)
            throw Error('Transformation must return synchronous, plain JSON-compatible TableData.');
          if (seen.has(v)) throw Error('Transformation output contains a cycle.');
          if (symbols(v).length) throw Error('Transformation output contains symbols.');
          seen.add(v);
          const props = descriptors(v);
          for (const key in props) {
            if (isArray(v) && key === 'length') continue;
            if (!('value' in props[key])) throw Error('Transformation output contains accessors.');
            check(props[key].value);
          }
          if (isArray(v)) for (let i = 0; i < v.length; i++) if (!(i in props)) throw Error('Transformation output contains sparse arrays.');
          seen.delete(v);
        }
        check(value);
        return stringify(value);
      };
    })()`,
        "serialization.js",
      ),
    );
    try {
      const input = context.unwrapResult(
        context.evalCode(
          `JSON.parse(${JSON.stringify(responseJSON)})`,
          "response.json",
        ),
      );
      try {
        const fn = context.unwrapResult(
          context.evalCode(
            `(function(response) {\n"use strict";\n${source}\n})`,
            "transformation.js",
          ),
        );
        try {
          const output = context.unwrapResult(
            context.callFunction(fn, context.undefined, input),
          );
          try {
            const json = context.unwrapResult(
              context.callFunction(serialize, context.undefined, output),
            );
            try {
              return JSON.parse(context.getString(json));
            } finally {
              json.dispose();
            }
          } finally {
            output.dispose();
          }
        } finally {
          fn.dispose();
        }
      } finally {
        input.dispose();
      }
    } finally {
      serialize.dispose();
    }
  } catch (error) {
    if (Date.now() >= deadline)
      throw new Error(`Transformation timed out after ${timeoutMs} ms.`, {
        cause: error,
      });
    throw new Error(
      `Transformation failed: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  } finally {
    context.dispose();
    runtime.dispose();
  }
}
