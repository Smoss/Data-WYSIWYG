import { afterEach, expect, it, vi } from "vitest";
import { createOpenRouterAdapter } from "../examples/playground/src/openrouter.js";

afterEach(() => vi.restoreAllMocks());
const signal = () => new AbortController().signal;

it("assembles streamed OpenRouter tool arguments and sends tool results using the wire protocol", async () => {
  const events = [
    {
      choices: [
        {
          delta: {
            content: "Building ",
            tool_calls: [
              {
                index: 0,
                id: "call-1",
                function: { name: "inspect_dashboard", arguments: "{" },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          delta: {
            content: "now.",
            tool_calls: [{ index: 0, function: { arguments: "}" } }],
          },
        },
      ],
    },
  ];
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        events.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("") +
          "data: [DONE]\n\n",
      ),
    );
  const onText = vi.fn();
  const adapter = createOpenRouterAdapter({
    apiKey: "test-key",
    model: "test/model",
  });
  const result = await adapter.complete({
    messages: [{ role: "tool", content: "{}", toolCallId: "previous" }],
    tools: [],
    signal: signal(),
    onText,
  });
  expect(result).toEqual({
    content: "Building now.",
    toolCalls: [{ id: "call-1", name: "inspect_dashboard", arguments: "{}" }],
  });
  expect(
    JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).messages[0]
      .tool_call_id,
  ).toBe("previous");
  expect(onText).toHaveBeenCalledTimes(2);
});
it("rejects truncated provider streams before any tool can be executed", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response('data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n'),
  );
  await expect(
    createOpenRouterAdapter({ apiKey: "test", model: "test" }).complete({
      messages: [],
      tools: [],
      signal: signal(),
      onText: () => {},
    }),
  ).rejects.toThrow("unexpectedly");
});

it("preserves provider continuation metadata across tool rounds without displaying it", async () => {
  const detailChunks = [
    { type: "reasoning.text", index: 0, text: "first " },
    { type: "reasoning.text", index: 0, text: "second" },
    { type: "reasoning.encrypted", id: "opaque", data: "signature" },
  ];
  const body =
    detailChunks
      .map(
        (detail) =>
          `data: ${JSON.stringify({ choices: [{ delta: { reasoning_details: [detail] } }] })}\n\n`,
      )
      .join("") +
    'data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n';
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(body));
  const adapter = createOpenRouterAdapter({ apiKey: "test", model: "test" });
  const onText = vi.fn();
  const first = await adapter.complete({
    messages: [],
    tools: [],
    signal: signal(),
    onText,
  });
  expect(first.providerMetadata).toEqual({
    reasoningDetails: [
      { type: "reasoning.text", index: 0, text: "first second" },
      { type: "reasoning.encrypted", id: "opaque", data: "signature" },
    ],
  });
  expect(onText).toHaveBeenCalledExactlyOnceWith("Ready");
  await adapter.complete({
    messages: [{ role: "assistant", ...first }],
    tools: [],
    signal: signal(),
    onText: () => {},
  });
  expect(
    JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).messages[0]
      .reasoning_details,
  ).toEqual(first.providerMetadata?.reasoningDetails);
});

it("pins the requested OpenRouter model and provider without fallbacks", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        'data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n',
      ),
    );
  const adapter = createOpenRouterAdapter({
    apiKey: "test-key",
    model: "z-ai/glm-5.3-flash",
    provider: { only: ["deepinfra/fp4"], allow_fallbacks: false },
  });
  await adapter.complete({
    messages: [],
    tools: [],
    signal: signal(),
    onText: () => {},
  });
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
    model: "z-ai/glm-5.3-flash",
    stream: true,
    provider: {
      only: ["deepinfra/fp4"],
      allow_fallbacks: false,
      require_parameters: true,
    },
  });
});

it("uses OpenRouter Auto without restricting providers or disabling fallbacks", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        'data: {"choices":[{"delta":{"content":"Ready"}}]}\n\ndata: [DONE]\n\n',
      ),
    );
  await createOpenRouterAdapter({
    apiKey: "test",
    model: "openrouter/auto",
  }).complete({ messages: [], tools: [], signal: signal(), onText: () => {} });
  const request = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
  expect(request.model).toBe("openrouter/auto");
  expect(request.provider).toEqual({ require_parameters: true });
});
