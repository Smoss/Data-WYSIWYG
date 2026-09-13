import { useContext, useId, useLayoutEffect, useRef, useState } from "react";
import type { Connector } from "@data-wysiwyg/data";
import type { ControlledProps } from "./state.js";
import {
  createQuerySession,
  QuerySessionContext,
  useQueryGeneration,
  useDatabaseSchema,
  useQueryExecution,
} from "./queryState.js";
export { createQuerySession, QuerySessionContext } from "./queryState.js";

export interface Connection {
  id: string;
  name: string;
  connector: Connector;
}
export interface QueryDatasetEditorProps extends ControlledProps {
  datasetId: string;
  connections: readonly Connection[];
}
export function connectionError(
  connections: readonly Connection[],
): string | undefined {
  const ids = new Set<string>();
  for (const connection of connections) {
    if (!connection.id || ids.has(connection.id))
      return "Connections must have unique, non-empty IDs.";
    ids.add(connection.id);
  }
}
function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name) ?? [];
    group.push(item);
    groups.set(name, group);
  }
  return groups;
}
export function QueryDatasetEditor(props: QueryDatasetEditorProps) {
  const [localSession] = useState(createQuerySession);
  const sharedSession = useContext(QuerySessionContext);
  const expected = useRef(props.value);
  useLayoutEffect(() => {
    if (expected.current !== props.value) {
      expected.current = props.value;
      localSession.generation++;
      localSession.notify();
    }
  }, [props.value, localSession]);
  return (
    <QuerySessionContext.Provider value={sharedSession ?? localSession}>
      <QueryEditor
        key={props.datasetId}
        {...props}
        onChange={(next) => {
          expected.current = next;
          props.onChange(next);
        }}
      />
    </QuerySessionContext.Provider>
  );
}

function QueryEditor({
  value,
  onChange,
  datasetId,
  connections,
  executionOptions,
  className = "",
}: QueryDatasetEditorProps) {
  const session = useContext(QuerySessionContext)!;
  const sqlId = useId();
  const dataset = value.datasets.find((d) => d.id === datasetId);
  const source = dataset?.kind === "source" ? dataset : undefined;
  const query = source?.query;
  const configurationError = connectionError(connections);
  const connection = configurationError
    ? undefined
    : connections.find((c) => c.id === query?.connectionId);
  const generation = useQueryGeneration(session);
  const [draft, setDraft] = useState(query?.sql ?? "");
  const [search, setSearch] = useState("");
  const discovery = useDatabaseSchema(session, connection);
  const execution = useQueryExecution(session, {
    value,
    onChange,
    datasetId,
    source,
    connection,
    executionOptions,
  });
  useLayoutEffect(() => {
    setDraft(query?.sql ?? "");
  }, [query, generation]);

  const schema =
    discovery.state.status === "success" ? discovery.state.data : undefined;
  const schemaError =
    discovery.state.status === "error" ? discovery.state.error : "";
  const schemaPending = discovery.state.status === "loading";
  const {
    pending,
    feedback: { error, notice },
    updateQuery,
  } = execution;
  function saveDraft() {
    if (query && draft !== query.sql) updateQuery({ ...query, sql: draft });
  }
  function run() {
    saveDraft();
    void execution.run();
  }
  if (!source || !query) return null;
  const changed =
    !query.lastRun ||
    query.lastRun.sql !== draft ||
    query.lastRun.connectionId !== query.connectionId;
  const filter = search.trim().toLocaleLowerCase();
  const tables = (schema?.tables ?? []).filter((table) =>
    [
      table.catalog,
      table.schema,
      table.name,
      ...table.columns.map((c) => c.name),
    ].some((name) => name?.toLocaleLowerCase().includes(filter)),
  );
  const catalogs = groupBy(tables, (table) => table.catalog ?? "");
  return (
    <section className={`dw-query ${className}`} aria-label="Database query">
      {configurationError && <p role="alert">{configurationError}</p>}
      <label>
        Connection
        <select
          value={query.connectionId}
          onChange={(e) =>
            updateQuery({
              ...query,
              sql: draft,
              connectionId: e.target.value,
            })
          }
        >
          {!connection && (
            <option value={query.connectionId}>
              {query.connectionId
                ? `${query.connectionId} (unavailable)`
                : "Choose a connection"}
            </option>
          )}
          {connections.map((c, i) => (
            <option key={`${c.id}:${i}`} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {!connection && !configurationError && (
        <p>
          Connection unavailable. Saved results remain available; select a
          connection to run SQL.
        </p>
      )}
      <div className="dw-query-workspace">
        <aside className="dw-schema" aria-label="Database schema">
          <label>
            Search tables and columns
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!connection || schemaPending}
            onClick={discovery.refresh}
          >
            Refresh schema
          </button>
          {schemaPending && <p role="status">Loading schema…</p>}
          {schemaError && (
            <p role="alert">{schemaError} Use Refresh schema to retry.</p>
          )}
          {schema && !tables.length && <p>No matching tables or columns.</p>}
          {Array.from(catalogs, ([catalog, catalogTables]) => (
            <div key={catalog}>
              {catalog && <h4>{catalog}</h4>}
              {Array.from(
                groupBy(catalogTables, (table) => table.schema ?? ""),
                ([namespace, schemaTables]) => (
                  <div key={namespace}>
                    {namespace && <h5>{namespace}</h5>}
                    {schemaTables.map((table) => (
                      <details
                        key={JSON.stringify([
                          table.catalog,
                          table.schema,
                          table.name,
                        ])}
                      >
                        <summary>
                          {table.name} <small>{table.kind}</small>
                        </summary>
                        {table.description && <p>{table.description}</p>}
                        <ul>
                          {table.columns.map((column) => (
                            <li key={column.id}>
                              <strong>{column.name}</strong> · {column.type}
                              {column.nativeType &&
                                ` (${column.nativeType})`} ·{" "}
                              {column.nullable ? "nullable" : "not null"}
                              {column.description && (
                                <p>{column.description}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ))}
                  </div>
                ),
              )}
            </div>
          ))}
        </aside>
        <div className="dw-sql">
          <label htmlFor={sqlId}>SQL</label>
          <textarea
            id={sqlId}
            spellCheck={false}
            value={draft}
            onBlur={saveDraft}
            onChange={(e) => {
              execution.invalidate();
              setDraft(e.target.value);
            }}
          />
          <button
            type="button"
            disabled={!connection || !draft.trim() || pending}
            onClick={run}
          >
            {pending ? "Running…" : changed ? "Run" : "Refresh"}
          </button>
          <p role="status">
            {pending
              ? "Running query…"
              : !query.lastRun
                ? "Not run"
                : changed
                  ? "Query changed since last run. Showing previous results."
                  : `Last successful run: ${query.lastRun.completedAt} · ${source.data.rowIds.length.toLocaleString()} rows`}
          </p>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
        </div>
      </div>
    </section>
  );
}
