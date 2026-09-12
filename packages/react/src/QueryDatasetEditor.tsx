import {
  createContext,
  useContext,
  useId,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DataFrame,
  type Connector,
  type DatabaseSchema,
} from "@data-wysiwyg/data";
import type { DashboardDocument, DatasetQuery } from "@data-wysiwyg/document";
import type { ControlledProps } from "./state.js";

export interface Connection {
  id: string;
  name: string;
  connector: Connector;
}
export interface QueryDatasetEditorProps extends ControlledProps {
  datasetId: string;
  connections: readonly Connection[];
}
type SchemaEntry = { connector: Connector; promise: Promise<DatabaseSchema> };
export function createQuerySession() {
  const listeners = new Set<() => void>();
  return {
    schemas: new Map<string, SchemaEntry>(),
    generation: 0,
    active: new Set<string>(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
}
export const QuerySessionContext = createContext<ReturnType<
  typeof createQuerySession
> | null>(null);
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
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function QueryDatasetEditor(props: QueryDatasetEditorProps) {
  const [localSession] = useState(createQuerySession);
  const sharedSession = useContext(QuerySessionContext);
  const expected = useRef(props.value);
  if (expected.current !== props.value) {
    localSession.generation++;
    expected.current = props.value;
  }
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
  const [draft, setDraft] = useState(query?.sql ?? "");
  const [savedQuery, setSavedQuery] = useState(query);
  const [savedGeneration, setSavedGeneration] = useState(session.generation);
  if (savedQuery !== query || savedGeneration !== session.generation) {
    setSavedQuery(query);
    setSavedGeneration(session.generation);
    setDraft(query?.sql ?? "");
  }
  const [schema, setSchema] = useState<DatabaseSchema>();
  const [schemaError, setSchemaError] = useState("");
  const [schemaPending, setSchemaPending] = useState(false);
  const [schemaRevision, setSchemaRevision] = useState(0);
  const [search, setSearch] = useState("");
  const pending = useSyncExternalStore(
    session.subscribe,
    () => session.active.has(datasetId),
    () => false,
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef(0);
  const mounted = useRef(true);
  const latest = useRef({
    value,
    onChange,
    source,
    connection,
    generation: session.generation,
  });
  const previous = latest.current;
  if (
    previous.source?.query !== query ||
    previous.source?.data !== source?.data ||
    previous.connection?.connector !== connection?.connector ||
    previous.generation !== session.generation
  ) {
    request.current++;
    if (error) setError("");
    if (notice) setNotice("");
  }
  latest.current = {
    value,
    onChange,
    source,
    connection,
    generation: session.generation,
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current++;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setSchema(undefined);
    setSchemaError("");
    setSchemaPending(!!connection);
    if (!connection) return;
    const { id, connector } = connection;
    let entry = session.schemas.get(id);
    if (!entry || entry.connector !== connector) {
      entry = {
        connector,
        promise: Promise.resolve().then(() => connector.discoverSchema()),
      };
      session.schemas.set(id, entry);
    }
    entry.promise.then(
      (result) => {
        if (active) {
          setSchema(result);
          setSchemaPending(false);
        }
      },
      (err) => {
        if (session.schemas.get(id) === entry) session.schemas.delete(id);
        if (active) {
          setSchemaError(message(err));
          setSchemaPending(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [connection?.id, connection?.connector, schemaRevision, session]);

  function emit(next: DashboardDocument) {
    latest.current = {
      ...latest.current,
      value: next,
      source: next.datasets.find(
        (d) => d.id === datasetId && d.kind === "source",
      ) as typeof source,
    };
    latest.current.onChange(next);
  }
  function updateQuery(nextQuery: DatasetQuery) {
    const current = latest.current;
    if (!current.source) return;
    request.current++;
    setError("");
    setNotice("");
    emit({
      ...current.value,
      datasets: current.value.datasets.map((d) =>
        d.id === datasetId ? { ...current.source!, query: nextQuery } : d,
      ),
    });
  }
  function saveDraft() {
    const current = latest.current.source?.query;
    if (current && draft !== current.sql)
      updateQuery({ ...current, sql: draft });
  }
  async function run() {
    if (!connection || !query || !draft.trim() || session.active.has(datasetId))
      return;
    saveDraft();
    const current = latest.current;
    const executed = current.source!.query!;
    const token = ++request.current;
    const generation = session.generation;
    session.active.add(datasetId);
    session.notify();
    setError("");
    setNotice("");
    const valid = () =>
      mounted.current &&
      request.current === token &&
      session.generation === generation;
    try {
      const result = await connection.connector.query(executed.sql);
      if (!valid()) return;
      const maxRows = executionOptions?.maxRows ?? 1_000_000;
      if (result.rowIds.length > maxRows)
        throw new Error(
          `Query result exceeds ${maxRows.toLocaleString()} rows. Narrow your SQL query and run again.`,
        );
      const data = new DataFrame(result).toJSON();
      const changed = current.source!.data.columns.filter(
        (old) =>
          !data.columns.some(
            (next) => next.id === old.id && next.type === old.type,
          ),
      );
      const nextSource = {
        ...latest.current.source!,
        data,
        query: {
          ...executed,
          lastRun: {
            connectionId: executed.connectionId,
            sql: executed.sql,
            completedAt: new Date().toISOString(),
          },
        },
      };
      emit({
        ...latest.current.value,
        datasets: latest.current.value.datasets.map((d) =>
          d.id === datasetId ? nextSource : d,
        ),
      });
      setNotice(
        changed.length
          ? `Output schema changed: ${changed.map((c) => c.name).join(", ")}. Check dependent transformations and widgets.`
          : "",
      );
    } catch (err) {
      if (valid()) setError(message(err));
    } finally {
      session.active.delete(datasetId);
      session.notify();
    }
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
              ...latest.current.source!.query!,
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
            onClick={() => {
              if (connection) session.schemas.delete(connection.id);
              setSchemaRevision((n) => n + 1);
            }}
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
              request.current++;
              setDraft(e.target.value);
              setError("");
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
