import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DataFrame } from "@data-wysiwyg/data";
import type { Dataset, GraphQLDatasetQuery } from "@data-wysiwyg/document";
import { transformGraphQLResponse } from "@data-wysiwyg/worker";
import {
  connectionError,
  type GraphQLConnection,
  type QueryDatasetEditorProps,
} from "./QueryDatasetEditor.js";
import { graphqlRequest, graphqlResponseJSON } from "./graphql.js";
import {
  QuerySessionContext,
  graphqlRequestKey,
  useQueryGeneration,
} from "./queryState.js";

type Source = Omit<Extract<Dataset, { kind: "source" }>, "query"> & {
  query: GraphQLDatasetQuery;
};
export function GraphQLDatasetEditor(props: QueryDatasetEditorProps) {
  const fieldId = useId();
  const session = useContext(QuerySessionContext)!;
  const generation = useQueryGeneration(session);
  const pending = useSyncExternalStore(
    session.subscribe,
    () => session.active.has(props.datasetId),
    () => false,
  );
  const [feedback, setFeedback] = useState<{ error?: string; notice?: string }>(
    {},
  );
  const [, refresh] = useState(0);
  const dataset = props.value.datasets.find((d) => d.id === props.datasetId);
  const source =
    dataset?.kind === "source" && dataset.query?.kind === "graphql"
      ? (dataset as Source)
      : undefined;
  const query = source?.query;
  const configurationError = connectionError(props.connections);
  const connection = configurationError
    ? undefined
    : props.connections.find(
        (c): c is GraphQLConnection =>
          c.kind === "graphql" && c.id === query?.connectionId,
      );
  const current = useRef({
    props,
    source,
    connection,
    token: 0,
    mounted: false,
    generation,
  });
  useLayoutEffect(() => {
    const old = current.current;
    if (
      old.source?.query !== query ||
      old.source?.data !== source?.data ||
      old.connection?.connector !== connection?.connector ||
      old.generation !== generation
    ) {
      old.token++;
      setFeedback({});
    }
    Object.assign(old, { props, source, connection, generation });
  });
  useLayoutEffect(() => {
    current.current.mounted = true;
    return () => {
      current.current.mounted = false;
      current.current.token++;
    };
  }, []);
  const stored = session.responses.get(props.datasetId);
  const cached =
    stored &&
    query &&
    connection &&
    stored.generation === generation &&
    stored.key === graphqlRequestKey(query) &&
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
  function edit(patch: Partial<GraphQLDatasetQuery>) {
    const state = current.current;
    if (!state.source) return;
    const next = { ...state.source.query, ...patch };
    if (graphqlRequestKey(next) !== graphqlRequestKey(state.source.query))
      session.responses.delete(state.props.datasetId);
    state.token++;
    setFeedback({});
    emit({ ...state.source, query: next });
  }
  async function run(fetchResponse: boolean) {
    const state = current.current;
    const executed = state.source?.query;
    const connector = state.connection?.connector;
    const datasetId = state.props.datasetId;
    if (!executed || !connector || session.active.has(datasetId)) return;
    const token = ++state.token;
    const startedGeneration = session.generation;
    const valid = () =>
      current.current.mounted &&
      current.current.token === token &&
      session.generation === startedGeneration;
    session.active.add(datasetId);
    session.notify();
    setFeedback({});
    try {
      let entry = session.responses.get(datasetId);
      if (fetchResponse) {
        const request = graphqlRequest(executed);
        const response = await connector.execute(request);
        if (!valid()) return;
        entry = {
          generation: startedGeneration,
          connector,
          key: graphqlRequestKey(executed),
          responseJSON: graphqlResponseJSON(response),
          fetchedAt: new Date().toISOString(),
        };
        session.responses.set(datasetId, entry);
        refresh((n) => n + 1);
      }
      if (
        !entry ||
        entry.generation !== startedGeneration ||
        entry.connector !== connector ||
        entry.key !== graphqlRequestKey(executed)
      )
        throw new Error("Fetch this query before applying its transformation.");
      const result = await transformGraphQLResponse(
        executed.transformation,
        entry.responseJSON,
        current.current.props.transformationOptions,
      );
      if (!valid()) return;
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
        },
      });
      setFeedback({
        notice: changed.length
          ? `Output schema changed: ${changed.map((c) => c.name).join(", ")}. Check dependent transformations and widgets.`
          : undefined,
      });
    } catch (error) {
      if (valid())
        setFeedback({
          error: error instanceof Error ? error.message : String(error),
        });
    } finally {
      session.active.delete(datasetId);
      session.notify();
    }
  }
  if (!query || !source) return null;
  const lastRun = query.lastRun;
  const changed =
    !lastRun ||
    graphqlRequestKey(lastRun) !== graphqlRequestKey(query) ||
    lastRun.transformation !== query.transformation;
  return (
    <section
      className={`dw-query ${props.className ?? ""}`}
      aria-label="GraphQL query"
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
          {props.connections
            .filter((c) => c.kind === "graphql")
            .map((c) => (
              <option key={c.id} value={c.id}>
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
          disabled={pending || !connection || !query.query.trim()}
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
          <summary>Raw GraphQL response</summary>
          <pre className="dw-graphql-response">
            {JSON.stringify(JSON.parse(cached.responseJSON), null, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
