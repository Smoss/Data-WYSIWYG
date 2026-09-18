import { useQueryExecution } from "./useQueryExecution.js";
import { useContext, useId, useState } from "react";
import { DataFrame } from "@data-wysiwyg/data";
import type {
  Dataset,
  GraphQLDatasetQuery,
  MCPDatasetQuery,
} from "@data-wysiwyg/document";
import { transformJSONResponse } from "@data-wysiwyg/worker";
import {
  type GraphQLConnection,
  type MCPConnection,
  type TypedQueryEditorProps,
} from "./QueryDatasetEditor.js";
import { mcpRequest, mcpResponseJSON } from "./mcp.js";
import { graphqlRequest, graphqlResponseJSON } from "./graphql.js";
import { QuerySessionContext, jsonRequestKey } from "./queryState.js";

type Source = Omit<Extract<Dataset, { kind: "source" }>, "query"> & {
  query: GraphQLDatasetQuery | MCPDatasetQuery;
};
export function JSONDatasetEditor(
  props: TypedQueryEditorProps<GraphQLConnection | MCPConnection>,
) {
  const fieldId = useId();
  const session = useContext(QuerySessionContext)!;
  const [, refresh] = useState(0);
  const dataset = props.value.datasets.find((d) => d.id === props.datasetId);
  const source =
    dataset?.kind === "source" &&
    (dataset.query?.kind === "graphql" || dataset.query?.kind === "mcp")
      ? (dataset as Source)
      : undefined;
  const query = source?.query;
  const configurationError = props.configurationError;
  const connection = configurationError
    ? undefined
    : props.connections.find((c) => c.id === query?.connectionId);
  const execution = useQueryExecution(
    session,
    props.datasetId,
    { props, source, connection },
    (input) => [
      input.source?.query,
      input.source?.data,
      input.connection?.connector,
    ],
  );
  const { latest: current, generation, pending, feedback } = execution;
  const stored = session.responses.get(props.datasetId);
  const cached =
    stored &&
    query &&
    connection &&
    stored.generation === generation &&
    stored.key === jsonRequestKey(query) &&
    stored.connector === connection.connector
      ? stored
      : undefined;

  function emit(nextSource: Source) {
    const state = current.current;
    const next = {
      ...state.props.value,
      datasets: state.props.value.datasets.map((d) =>
        d.id === state.props.datasetId ? nextSource : d,
      ),
    };
    state.source = nextSource;
    state.props = { ...state.props, value: next };
    state.props.onChange(next);
  }
  function edit(patch: Partial<GraphQLDatasetQuery | MCPDatasetQuery>) {
    const state = current.current;
    if (!state.source) return;
    const next = { ...state.source.query, ...patch } as Source["query"];
    if (jsonRequestKey(next) !== jsonRequestKey(state.source.query))
      session.responses.delete(state.props.datasetId);
    execution.invalidate();
    emit({ ...state.source, query: next });
  }
  async function run(fetchResponse: boolean) {
    const state = current.current;
    const executed = state.source?.query;
    const connector = state.connection?.connector;
    const datasetId = state.props.datasetId;
    if (!executed || !connector) return;
    await execution.run(
      async ({ isCurrent, generation: startedGeneration }) => {
        let entry = session.responses.get(datasetId);
        if (fetchResponse) {
          const connection = state.connection!;
          let responseJSON: string;
          if (executed.kind === "graphql" && connection.kind === "graphql") {
            responseJSON = graphqlResponseJSON(
              await connection.connector.execute(graphqlRequest(executed)),
            );
          } else if (executed.kind === "mcp" && connection.kind === "mcp") {
            responseJSON = mcpResponseJSON(
              await connection.connector.execute(mcpRequest(executed)),
            );
          } else {
            throw new Error("Connection does not match the dataset protocol.");
          }
          if (!isCurrent()) return;
          entry = {
            generation: startedGeneration,
            connector,
            key: jsonRequestKey(executed),
            responseJSON,
            fetchedAt: new Date().toISOString(),
          };
          session.responses.set(datasetId, entry);
          refresh((n) => n + 1);
        }
        if (
          !entry ||
          entry.generation !== startedGeneration ||
          entry.connector !== connector ||
          entry.key !== jsonRequestKey(executed)
        )
          throw new Error(
            "Fetch this query before applying its transformation.",
          );
        const result = await transformJSONResponse(
          executed.transformation,
          entry.responseJSON,
          current.current.props.transformationOptions,
        );
        if (!isCurrent()) return;
        const maxRows =
          current.current.props.executionOptions?.maxRows ?? 1_000_000;
        if (result.rowIds.length > maxRows)
          throw new Error(
            `Transformation result exceeds ${maxRows.toLocaleString()} rows.`,
          );
        const data = new DataFrame(result).toJSON();
        const latest = current.current.source!;
        const changed = latest.data.columns.filter(
          (old) =>
            !data.columns.some(
              (next) => next.id === old.id && next.type === old.type,
            ),
        );
        const { lastRun: _lastRun, ...definition } = executed;
        void _lastRun;
        emit({
          ...latest,
          data,
          query: {
            ...definition,
            lastRun: {
              ...definition,
              fetchedAt: entry.fetchedAt,
              completedAt: new Date().toISOString(),
            },
          } as Source["query"],
        });
        return changed.length
          ? `Output schema changed: ${changed.map((c) => c.name).join(", ")}. Check dependent transformations and widgets.`
          : undefined;
      },
    );
  }
  if (!query || !source) return null;
  const lastRun = query.lastRun;
  const changed =
    !lastRun ||
    jsonRequestKey(lastRun) !== jsonRequestKey(query) ||
    lastRun.transformation !== query.transformation;
  return (
    <section
      className={`dw-query ${props.className ?? ""}`}
      aria-label={query.kind === "mcp" ? "MCP tool" : "GraphQL query"}
    >
      {configurationError && <p role="alert">{configurationError}</p>}
      <label>
        Connection
        <select
          value={query.connectionId}
          onChange={(e) => edit({ connectionId: e.target.value })}
        >
          {!connection && (
            <option value={query.connectionId}>
              Unavailable connection ({query.connectionId || "none"})
            </option>
          )}
          {props.connections.map((c, i) => (
            <option key={`${c.id}:${i}`} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {!connection && (
        <p role="status">
          Connection unavailable. The saved dataset remains usable.
        </p>
      )}
      <div className="dw-sql dw-graphql-fields">
        {query.kind === "graphql" ? (
          <>
            <div className="dw-graphql-field">
              <label htmlFor={`${fieldId}-query`}>GraphQL</label>
              <textarea
                id={`${fieldId}-query`}
                spellCheck={false}
                rows={8}
                value={query.query}
                onChange={(e) => edit({ query: e.target.value })}
              />
            </div>
            <div className="dw-graphql-field">
              <label htmlFor={`${fieldId}-variables`}>Variables (JSON)</label>
              <textarea
                id={`${fieldId}-variables`}
                spellCheck={false}
                rows={4}
                value={query.variables}
                onChange={(e) => edit({ variables: e.target.value })}
              />
            </div>
            <div className="dw-graphql-field">
              <label htmlFor={`${fieldId}-operation`}>Operation name</label>
              <input
                id={`${fieldId}-operation`}
                value={query.operationName ?? ""}
                onChange={(e) => edit({ operationName: e.target.value })}
              />
            </div>
          </>
        ) : (
          <>
            <div className="dw-graphql-field">
              <label htmlFor={`${fieldId}-tool`}>Tool name</label>
              <input
                id={`${fieldId}-tool`}
                value={query.tool}
                onChange={(e) => edit({ tool: e.target.value })}
              />
            </div>
            <div className="dw-graphql-field">
              <label htmlFor={`${fieldId}-arguments`}>Arguments (JSON)</label>
              <textarea
                id={`${fieldId}-arguments`}
                spellCheck={false}
                rows={4}
                value={query.arguments}
                onChange={(e) => edit({ arguments: e.target.value })}
              />
            </div>
          </>
        )}
        <div className="dw-graphql-field">
          <label htmlFor={`${fieldId}-transformation`}>
            JavaScript transformation
          </label>
          <textarea
            id={`${fieldId}-transformation`}
            spellCheck={false}
            rows={15}
            value={query.transformation}
            onChange={(e) => edit({ transformation: e.target.value })}
          />
        </div>
        <p className="dw-muted">
          Write a synchronous function body using response and return TableData:
          columns, rowIds, and values. No network access or imports. Keep column
          IDs stable; define columns even for empty results.
        </p>
      </div>
      <div className="dw-query-actions">
        <button
          type="button"
          disabled={
            pending ||
            !connection ||
            !(query.kind === "graphql" ? query.query : query.tool).trim()
          }
          onClick={() => void run(true)}
        >
          {pending ? "Running…" : lastRun ? "Refresh" : "Run"}
        </button>
        <button
          type="button"
          disabled={pending || !cached || !connection}
          onClick={() => void run(false)}
        >
          Apply transformation
        </button>
      </div>
      <p role="status">
        {lastRun
          ? `${changed ? "Definition changed since last successful run. " : ""}Last successful run: ${lastRun.completedAt} · ${source.data.rowIds.length.toLocaleString()} rows`
          : "Not run yet."}
      </p>
      {feedback.error && <p role="alert">{feedback.error}</p>}
      {feedback.notice && <p role="status">{feedback.notice}</p>}
      {cached && (
        <details>
          <summary>
            Raw {query.kind === "graphql" ? "GraphQL" : "MCP"} response
          </summary>
          <pre className="dw-graphql-response">
            {JSON.stringify(JSON.parse(cached.responseJSON), null, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
