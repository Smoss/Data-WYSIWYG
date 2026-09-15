import type { SQLDatasetQuery } from "@data-wysiwyg/document";
import type { TransformationOptions } from "@data-wysiwyg/worker";
import { JSONDatasetEditor } from "./JSONDatasetEditor.js";
import { useContext, useId, useLayoutEffect, useRef, useState } from "react";
import {
  groupConnections,
  type Connection,
  type SQLConnection,
} from "./connections.js";
import type { ControlledProps } from "./state.js";
import {
  createQuerySession,
  QuerySessionContext,
  useQueryEditorState,
  reconcileJSONCache,
} from "./queryState.js";
export { createQuerySession, QuerySessionContext } from "./queryState.js";

export type {
  Connection,
  SQLConnection,
  GraphQLConnection,
  MCPConnection,
} from "./connections.js";
export { connectionError } from "./connections.js";
export interface QueryDatasetEditorProps extends ControlledProps {
  transformationOptions?: TransformationOptions;
  datasetId: string;
  connections: readonly Connection[];
}
export type TypedQueryEditorProps<C> = Omit<
  QueryDatasetEditorProps,
  "connections"
> & {
  connections: readonly C[];
  configurationError?: string;
};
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
  const session = sharedSession ?? localSession;
  useLayoutEffect(() => {
    reconcileJSONCache(session, props.value, props.connections);
  });
  const dataset = props.value.datasets.find((d) => d.id === props.datasetId);
  const connections = groupConnections(props.connections);
  const expected = useRef(props.value);
  useLayoutEffect(() => {
    if (expected.current !== props.value) {
      expected.current = props.value;
      localSession.generation++;
      localSession.notify();
    }
  }, [props.value, localSession]);
  const editorProps = {
    ...props,
    configurationError: connections.error,
    onChange: (next: QueryDatasetEditorProps["value"]) => {
      expected.current = next;
      props.onChange(next);
    },
  };
  function renderEditor() {
    if (dataset?.kind !== "source" || !dataset.query) return null;
    const kind = dataset.query.kind;
    switch (kind) {
      case "sql":
        return (
          <QueryEditor
            key={props.datasetId}
            {...editorProps}
            connections={connections.sql}
          />
        );
      case "mcp":
        return (
          <JSONDatasetEditor
            key={props.datasetId}
            {...editorProps}
            connections={connections.mcp}
          />
        );
      case "graphql":
        return (
          <JSONDatasetEditor
            key={props.datasetId}
            {...editorProps}
            connections={connections.graphql}
          />
        );
      default: {
        const unsupported: never = kind;
        throw new Error(`Unsupported query kind: ${unsupported}`);
      }
    }
  }
  return (
    <QuerySessionContext.Provider value={session}>
      {renderEditor()}
    </QuerySessionContext.Provider>
  );
}

function QueryEditor({
  value,
  onChange,
  datasetId,
  connections,
  executionOptions,
  configurationError,
  className = "",
}: TypedQueryEditorProps<SQLConnection>) {
  const session = useContext(QuerySessionContext)!;
  const sqlId = useId();
  const dataset = value.datasets.find((d) => d.id === datasetId);
  const source =
    dataset?.kind === "source" && dataset.query?.kind === "sql"
      ? (dataset as typeof dataset & { query?: SQLDatasetQuery })
      : undefined;
  const query = source?.query;
  const connection = configurationError
    ? undefined
    : connections.find((c) => c.id === query?.connectionId);
  const editor = useQueryEditorState(session, {
    value,
    onChange,
    datasetId,
    source,
    connection,
    executionOptions,
  });

  const {
    draft,
    search,
    schema: discovery,
    feedback: { error, notice },
  } = editor.state;
  const { pending } = editor;
  const schema = discovery.status === "success" ? discovery.data : undefined;
  const schemaError = discovery.status === "error" ? discovery.error : "";
  const schemaPending = discovery.status === "loading";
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
          onChange={(e) => editor.selectConnection(e.target.value)}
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
            <input
              value={search}
              onChange={(e) => editor.setSearch(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={!connection || schemaPending}
            onClick={editor.refreshSchema}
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
            onChange={(e) => editor.editDraft(e.target.value)}
          />
          <button
            type="button"
            disabled={!connection || !draft.trim() || pending}
            onClick={editor.run}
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
