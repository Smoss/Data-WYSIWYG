import { DataFrame, type TableData } from "@data-wysiwyg/data";
import {
  validateDocument,
  type Dataset,
  type DatasetQuery,
} from "@data-wysiwyg/document";
import { EngineClient, type ExecutionResult } from "@data-wysiwyg/worker";
import { connectionError, type Connection } from "./connections.js";
import { assistantInstructions, assistantTools, toolSchemas } from "./tools.js";
import { checkedTable, fetchJSONQuery, transformQueryResult } from "./query.js";
import type {
  AssistantAdapter,
  AssistantEvent,
  AssistantHost,
  AssistantMessage,
} from "./types.js";

interface QueryResult {
  query: DatasetQuery;
  connection: Connection;
  responseJSON: string;
  fetchedAt: string;
  table?: TableData;
  bytes: number;
}
function pageText(text: string, offset: number, limit: number) {
  return {
    text: text.slice(offset, offset + limit),
    totalCharacters: text.length,
    nextOffset: offset + limit < text.length ? offset + limit : null,
  };
}
function upsert<T extends { id: string }>(
  items: T[],
  updates: T[],
  removed: string[],
): T[] {
  if (new Set(updates.map((x) => x.id)).size !== updates.length)
    throw new Error("Duplicate update IDs.");
  if (updates.some((x) => removed.includes(x.id)))
    throw new Error("Cannot update and remove the same item.");
  const byId = new Map(updates.map((x) => [x.id, x]));
  return [
    ...items
      .filter((x) => !removed.includes(x.id))
      .map((x) => byId.get(x.id) ?? x),
    ...updates.filter((x) => !items.some((old) => old.id === x.id)),
  ];
}
function errors(result: ExecutionResult): Map<string, string> {
  return new Map([
    ...Object.entries(result.datasets)
      .filter(([, x]) => x.error)
      .map(([id, x]) => [`dataset:${id}`, x.error!] as const),
    ...Object.entries(result.widgets)
      .filter(([, x]) => x.error)
      .map(([id, x]) => [`widget:${id}`, x.error!] as const),
  ]);
}
/** Abort promptly even when a host connector cannot cancel its underlying request. */
async function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  let abort: () => void = () => {};
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        abort = () => reject(new DOMException("Stopped", "AbortError"));
        signal.addEventListener("abort", abort, { once: true });
      }),
    ]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
export class DashboardAssistant {
  private messages: AssistantMessage[] = [];
  private results = new Map<string, QueryResult>();
  private resultSequence = 0;
  private controller?: AbortController;
  private engine: EngineClient;
  constructor(private host: AssistantHost) {
    this.engine = new EngineClient(host.workerFactory);
  }
  stop() {
    this.controller?.abort();
    this.engine.cancel();
  }
  dispose() {
    this.stop();
    this.results.clear();
    this.messages = [];
    this.engine.dispose();
  }
  private connection(id: string): Connection {
    const connections = this.host.getConnections();
    const error = connectionError(connections);
    if (error) throw new Error(error);
    const connection = connections.find((c) => c.id === id);
    if (!connection || !connection.assistant)
      throw new Error(
        "Connection unavailable to the assistant. Host discovery metadata and read access are required.",
      );
    if (
      connection.kind === "sql" &&
      (!connection.assistant.readOnly || !connection.assistant.dialect.trim())
    )
      throw new Error(
        "SQL assistant access requires a dialect and host-enforced read-only access.",
      );
    if (connection.kind === "graphql" && !connection.assistant.schema.trim())
      throw new Error("GraphQL schema is missing.");
    return connection;
  }
  async tool(
    name: string,
    args: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    signal.throwIfAborted();
    switch (name) {
      case "inspect_dashboard": {
        toolSchemas.inspect_dashboard.parse(args);
        const doc = this.host.getDocument();
        const revision = this.host.getRevision();
        const result = await abortable(
          this.engine.execute(doc, this.host.executionOptions),
          signal,
        );
        signal.throwIfAborted();
        return {
          revision,
          datasets: doc.datasets.map((d) => ({
            ...d,
            ...(d.kind === "source" ? { data: undefined } : {}),
            ...result.datasets[d.id],
          })),
          widgets: doc.widgets,
          errors: Object.fromEntries(errors(result)),
          connections: this.host.getConnections().map((c) => {
            let unavailable: string | undefined;
            try {
              this.connection(c.id);
            } catch (e) {
              unavailable = (e as Error).message;
            }
            return {
              id: c.id,
              name: c.name,
              kind: c.kind,
              available: !unavailable,
              unavailable,
            };
          }),
        };
      }
      case "discover_source": {
        const input = toolSchemas.discover_source.parse(args);
        const c = this.connection(input.connectionId);
        const metadata =
          c.kind === "sql"
            ? {
                ...c.assistant,
                schema: await abortable(c.connector.discoverSchema(), signal),
              }
            : c.kind === "mcp"
              ? {
                  ...c.assistant,
                  tools: c.assistant!.tools.filter((t) => t.readOnly === true),
                }
              : c.assistant;
        signal.throwIfAborted();
        return pageText(JSON.stringify(metadata), input.offset, input.limit);
      }
      case "execute_query": {
        const { query } = toolSchemas.execute_query.parse(args);
        const c = this.connection(query.connectionId);
        if (c.kind !== query.kind)
          throw new Error("Query protocol does not match connection.");
        if (
          c.kind === "mcp" &&
          query.kind === "mcp" &&
          !c.assistant?.tools.some(
            (t) => t.name === query.tool && t.readOnly === true,
          )
        )
          throw new Error(
            "MCP tool is not authorized for assistant read access.",
          );
        const definition: DatasetQuery =
          query.kind === "sql" ? query : { ...query, transformation: "" };
        let table: TableData | undefined;
        let responseJSON: string;
        if (query.kind === "sql" && c.kind === "sql") {
          // Syntax filtering cannot enforce read-only SQL: the host connection must do so.
          table = checkedTable(
            await abortable(c.connector.query(query.sql), signal),
            this.host.executionOptions,
          );
          responseJSON = JSON.stringify(table);
        } else {
          responseJSON = await abortable(
            fetchJSONQuery(
              definition as Exclude<DatasetQuery, { kind: "sql" }>,
              c,
            ),
            signal,
          );
        }
        signal.throwIfAborted();
        const bytes = new TextEncoder().encode(responseJSON).byteLength;
        if (bytes > 64 * 1024 * 1024)
          throw new Error(
            "Query response exceeds the assistant's 64 MiB text limit. Narrow the request.",
          );
        const resultId = `result-${++this.resultSequence}`;
        const entry: QueryResult = {
          query: definition,
          connection: c,
          table,
          responseJSON,
          fetchedAt: new Date().toISOString(),
          bytes,
        };
        this.assertConnection(entry);
        this.results.set(resultId, entry);
        let retainedBytes = [...this.results.values()].reduce(
          (sum, result) => sum + result.bytes,
          0,
        );
        while (this.results.size > 20 || retainedBytes > 64 * 1024 * 1024) {
          const oldest = this.results.keys().next().value!;
          retainedBytes -= this.results.get(oldest)!.bytes;
          this.results.delete(oldest);
        }
        return { resultId, ...pageText(responseJSON, 0, 6000) };
      }
      case "inspect_result": {
        const input = toolSchemas.inspect_result.parse(args);
        const entry = this.results.get(input.resultId);
        if (!entry)
          throw new Error(
            "Query result expired or unknown. Execute the query again.",
          );
        this.assertConnection(entry);
        return pageText(entry.responseJSON, input.offset, input.limit);
      }
      case "inspect_dataset": {
        const input = toolSchemas.inspect_dataset.parse(args);
        const result = await abortable(
          this.engine.execute(
            this.host.getDocument(),
            this.host.executionOptions,
          ),
          signal,
        );
        const dataset = result.datasets[input.datasetId];
        if (!dataset || dataset.error)
          throw new Error(dataset?.error ?? "Unknown dataset.");
        const table = await abortable(
          this.engine.page(input.datasetId, input.offset, input.limit),
          signal,
        );
        return {
          ...table,
          totalRows: dataset.length,
          nextOffset:
            input.offset + input.limit < dataset.length
              ? input.offset + input.limit
              : null,
        };
      }
      case "apply_changes": {
        const input = toolSchemas.apply_changes.parse(args);
        const base = this.host.getDocument();
        const check = () => {
          signal.throwIfAborted();
          if (this.host.getRevision() !== input.revision)
            throw new Error(
              "Dashboard changed. Inspect it again before editing; no changes were applied.",
            );
        };
        check();
        const sources: Dataset[] = [];
        for (const source of input.sources) {
          const entry = this.results.get(source.resultId);
          if (!entry)
            throw new Error(
              "Query result expired or unknown. Execute the query again.",
            );
          this.assertConnection(entry);
          const query = entry.query;
          const data =
            query.kind === "sql"
              ? entry.table!
              : await abortable(
                  transformQueryResult(
                    source.transformation ?? "",
                    entry.responseJSON,
                    this.host.transformationOptions,
                    this.host.executionOptions,
                  ),
                  signal,
                );
          check();
          this.assertConnection(entry);
          const completedAt = new Date().toISOString();
          const savedQuery: DatasetQuery =
            query.kind === "sql"
              ? { ...query, lastRun: { ...query, completedAt } }
              : query.kind === "graphql"
                ? {
                    ...query,
                    transformation: source.transformation ?? "",
                    lastRun: {
                      ...query,
                      transformation: source.transformation ?? "",
                      fetchedAt: entry.fetchedAt,
                      completedAt,
                    },
                  }
                : {
                    ...query,
                    transformation: source.transformation ?? "",
                    lastRun: {
                      ...query,
                      transformation: source.transformation ?? "",
                      fetchedAt: entry.fetchedAt,
                      completedAt,
                    },
                  };
          sources.push({
            kind: "source",
            id: source.id,
            name: source.name,
            data: new DataFrame(data).toJSON(),
            query: savedQuery,
          });
        }
        const candidate = validateDocument({
          ...base,
          datasets: upsert(
            base.datasets,
            [...sources, ...input.derived],
            input.removeDatasetIds,
          ),
          widgets: upsert(base.widgets, input.widgets, input.removeWidgetIds),
        });
        const before = errors(
          await abortable(
            this.engine.execute(base, this.host.executionOptions),
            signal,
          ),
        );
        const after = await abortable(
          this.engine.execute(candidate, this.host.executionOptions),
          signal,
        );
        const changedDatasets = new Set(
          [...sources, ...input.derived].map((x) => x.id),
        );
        const changedWidgets = new Set(input.widgets.map((x) => x.id));
        // Existing unrelated broken items remain repairable; new/edited errors reject the whole batch.
        for (const [key, error] of errors(after)) {
          const changed = key.startsWith("dataset:")
            ? changedDatasets.has(key.slice(8))
            : changedWidgets.has(key.slice(7));
          if (changed || before.get(key) !== error)
            throw new Error(`${key}: ${error}`);
        }
        check();
        for (const source of input.sources)
          this.assertConnection(this.results.get(source.resultId)!);
        this.host.commit(candidate, input.revision);
        return {
          committed: true,
          revision: this.host.getRevision(),
          datasets: candidate.datasets.length,
          widgets: candidate.widgets.length,
        };
      }
      default:
        throw new Error(`Unknown assistant tool: ${name}`);
    }
  }
  private assertConnection(entry: QueryResult) {
    const current = this.connection(entry.query.connectionId);
    if (
      current.kind !== entry.connection.kind ||
      current.connector !== entry.connection.connector
    )
      throw new Error("Connection changed. Execute the query again.");
    if (
      entry.query.kind === "mcp" &&
      current.kind === "mcp" &&
      !current.assistant?.tools.some(
        (t) =>
          t.name === (entry.query as { tool: string }).tool &&
          t.readOnly === true,
      )
    )
      throw new Error("MCP tool access was removed.");
  }
  async send(
    prompt: string,
    adapter: AssistantAdapter,
    emit: (event: AssistantEvent) => void,
  ): Promise<void> {
    if (this.controller)
      throw new Error("An assistant turn is already running.");
    const controller = new AbortController();
    this.controller = controller;
    const { signal } = controller;
    // Keep protocol transcripts local to a turn. Subsequent turns use prose plus fresh inspection;
    // this bounds old result data and avoids dangling tool calls after cancellation/errors.
    const turn: AssistantMessage[] = [
      { role: "system", content: assistantInstructions },
      ...this.messages.slice(-12),
      { role: "user", content: prompt },
    ];
    let commits = 0;
    let toolCount = 0;
    let transcriptText = "";
    try {
      for (;;) {
        signal.throwIfAborted();
        emit({ kind: "status", text: "Thinking…" });
        let streamed = "";
        const response = await abortable(
          adapter.complete({
            messages: turn,
            tools: assistantTools,
            signal,
            onText: (text) => {
              if (!signal.aborted) {
                streamed += text;
                emit({ kind: "text", text });
              }
            },
          }),
          signal,
        );
        signal.throwIfAborted();
        if (
          response.content.startsWith(streamed) &&
          response.content.length > streamed.length
        )
          emit({ kind: "text", text: response.content.slice(streamed.length) });
        if (response.content) emit({ kind: "text", text: "\n\n" });
        transcriptText += response.content + "\n\n";
        const calls = response.toolCalls ?? [];
        turn.push({ role: "assistant", ...response });
        if (!calls.length) break;
        for (const call of calls) {
          if (++toolCount > 20)
            throw new Error(
              "Reached the 20-tool-call limit. Send a follow-up to continue.",
            );
          signal.throwIfAborted();
          emit({
            kind: "status",
            text:
              (
                {
                  execute_query: "Querying connected data…",
                  discover_source: "Discovering source…",
                  apply_changes: "Building dashboard…",
                } as Record<string, string>
              )[call.name] ?? "Inspecting data…",
          });
          let result: unknown;
          try {
            result = await this.tool(
              call.name,
              JSON.parse(call.arguments),
              signal,
            );
            if (call.name === "apply_changes") {
              commits++;
              emit({
                kind: "commit",
                text: "Dashboard updated. You can undo this change.",
              });
            }
          } catch (e) {
            signal.throwIfAborted();
            result = {
              error: e instanceof Error ? e.message : String(e),
              committed: false,
            };
          }
          turn.push({
            role: "tool",
            content: JSON.stringify(result),
            toolCallId: call.id,
          });
        }
      }
      this.messages.push(
        { role: "user", content: prompt },
        { role: "assistant", content: transcriptText || "Finished." },
      );
    } catch (e) {
      const reason = signal.aborted
        ? "Stopped."
        : e instanceof Error
          ? e.message
          : String(e);
      const text = `${reason} ${commits ? `${commits} dashboard change batch(es) remain applied and can be undone.` : "No dashboard changes were applied in this turn."}`;
      this.messages.push(
        { role: "user", content: prompt },
        { role: "assistant", content: text },
      );
      throw new Error(text, { cause: e });
    } finally {
      this.controller = undefined;
      this.messages = this.messages.slice(-12);
    }
  }
}
