import type { AssistantAdapter, AssistantToolCall } from "@data-wysiwyg/react";

export interface OpenRouterOptions {
  apiKey: string;
  model: string;
  provider?: { only?: readonly string[]; allow_fallbacks?: boolean };
}
/** Browser-capable adapter. Keys are retained only by this object, never in messages. */
export function createOpenRouterAdapter({
  apiKey,
  model,
  provider,
}: OpenRouterOptions): AssistantAdapter {
  return {
    async complete({ messages, tools, signal, onText }) {
      if (!apiKey.trim() || !model.trim())
        throw new Error("Configure an OpenRouter key and model.");
      const response = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          signal,
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            "Content-Type": "application/json",
            "X-OpenRouter-Title": "Data WYSIWYG Playground",
          },
          body: JSON.stringify({
            model,
            stream: true,
            provider: { ...provider, require_parameters: true },
            messages: messages.map((m) => ({
              role: m.role,
              content: m.content,
              ...(m.providerMetadata?.reasoningDetails !== undefined
                ? { reasoning_details: m.providerMetadata.reasoningDetails }
                : {}),
              ...(typeof m.providerMetadata?.reasoning === "string"
                ? { reasoning: m.providerMetadata.reasoning }
                : {}),
              ...(m.toolCallId ? { tool_call_id: m.toolCallId } : {}),
              ...(m.toolCalls?.length
                ? {
                    tool_calls: m.toolCalls.map((t) => ({
                      id: t.id,
                      type: "function",
                      function: { name: t.name, arguments: t.arguments },
                    })),
                  }
                : {}),
            })),
            tools: tools.map((t) => ({ type: "function", function: t })),
          }),
        },
      );
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(
          `OpenRouter request failed (${response.status}). Check your key, credits, model availability, and context size.`,
        );
      }
      if (!response.body)
        throw new Error("OpenRouter returned no response stream.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "",
        content = "",
        done = false,
        bytes = 0;
      const calls = new Map<number, AssistantToolCall>();
      const reasoningDetails: Array<Record<string, unknown>> = [];
      let reasoning = "";
      let sawReasoningDetails = false;
      function line(line: string) {
        if (!line.startsWith("data:")) return;
        const value = line.slice(5).trim();
        if (!value) return;
        if (value === "[DONE]") {
          done = true;
          return;
        }
        const event = JSON.parse(value);
        if (event.error)
          throw new Error(
            "OpenRouter interrupted the response. Check provider availability and retry.",
          );
        const choice = event.choices?.[0];
        if (choice?.finish_reason === "length")
          throw new Error(
            "Model output was truncated. Ask for a smaller change or choose another model.",
          );
        if (
          choice?.finish_reason === "error" ||
          choice?.finish_reason === "content_filter"
        )
          throw new Error("The provider could not complete this response.");
        const delta = choice?.delta;
        if (typeof delta?.reasoning === "string") reasoning += delta.reasoning;
        if (Array.isArray(delta?.reasoning_details)) {
          sawReasoningDetails = true;
          for (const detail of delta.reasoning_details as Array<
            Record<string, unknown>
          >) {
            const previous = reasoningDetails.at(-1);
            const field =
              detail.type === "reasoning.text"
                ? "text"
                : detail.type === "reasoning.summary"
                  ? "summary"
                  : undefined;
            if (
              field &&
              previous &&
              previous.type === detail.type &&
              previous.index === detail.index &&
              (!detail.id || !previous.id || detail.id === previous.id)
            ) {
              const combined =
                String(previous[field] ?? "") + String(detail[field] ?? "");
              Object.assign(previous, detail, { [field]: combined });
            } else reasoningDetails.push({ ...detail });
          }
        }
        if (typeof delta?.content === "string") {
          content += delta.content;
          onText(delta.content);
        }
        for (const part of delta?.tool_calls ?? []) {
          if (
            !Number.isInteger(part.index) ||
            part.index < 0 ||
            part.index > 19
          )
            throw new Error("Invalid streamed tool call index.");
          const call = calls.get(part.index) ?? {
            id: "",
            name: "",
            arguments: "",
          };
          if (part.id) call.id = part.id;
          if (part.function?.name) call.name += part.function.name;
          if (part.function?.arguments)
            call.arguments += part.function.arguments;
          calls.set(part.index, call);
        }
      }
      try {
        while (!done) {
          signal.throwIfAborted();
          const chunk = await reader.read();
          if (chunk.done) {
            buffer += decoder.decode();
            break;
          }
          bytes += chunk.value.length;
          if (bytes > 2 * 1024 * 1024)
            throw new Error(
              "Model response exceeds 2 MiB. Ask for a smaller change.",
            );
          buffer += decoder.decode(chunk.value, { stream: true });
          let end: number;
          while ((end = buffer.indexOf("\n")) >= 0) {
            line(buffer.slice(0, end).replace(/\r$/, ""));
            buffer = buffer.slice(end + 1);
          }
        }
        if (buffer.trim()) line(buffer.trim());
        if (!done)
          throw new Error(
            "OpenRouter stream ended unexpectedly. Retry the request.",
          );
        const toolCalls = [...calls.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, c]) => c);
        if (
          toolCalls.some((c) => !c.id || !c.name || !c.arguments) ||
          new Set(toolCalls.map((c) => c.id)).size !== toolCalls.length
        )
          throw new Error("Provider returned malformed tool calls.");
        return {
          content,
          ...(toolCalls.length ? { toolCalls } : {}),
          ...(sawReasoningDetails || reasoning
            ? {
                providerMetadata: sawReasoningDetails
                  ? { reasoningDetails }
                  : { reasoning },
              }
            : {}),
        };
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
  };
}

export async function listOpenRouterModels(
  signal?: AbortSignal,
): Promise<Array<{ id: string; name: string }>> {
  const response = await fetch("https://openrouter.ai/api/v1/models", {
    signal,
  });
  if (!response.ok)
    throw new Error(`Unable to load OpenRouter models (${response.status}).`);
  const json = await response.json();
  if (!Array.isArray(json.data))
    throw new Error("Invalid OpenRouter model list.");
  return json.data
    .filter(
      (m: { id?: unknown; name?: unknown; supported_parameters?: string[] }) =>
        typeof m.id === "string" &&
        typeof m.name === "string" &&
        m.supported_parameters?.includes("tools"),
    )
    .map((m: { id: string; name: string }) => ({ id: m.id, name: m.name }))
    .sort((a: { name: string }, b: { name: string }) =>
      a.name.localeCompare(b.name),
    );
}
