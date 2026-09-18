# Data WYSIWYG

An embeddable React library for visual dataset preparation and dashboards, backed by a standalone TypeScript dataframe engine. The example application demonstrates integration; application state and persistence belong to the host.

## Local HTML documentation

Open [docs/index.html](docs/index.html) directly in your browser. The local guide includes API references, integration recipes, searchable sections, copy buttons, and print styles. No server or internet connection is required.

## Run the workspace

Requires pnpm 11. The SQLite example and integration tests require a Node.js runtime with unflagged `node:sqlite` support; tested with Node.js 25.2.1. The core library remains browser-compatible.

```sh
pnpm install
pnpm dev
```

The example starts at http://127.0.0.1:5173 with an editable U.S. GDP chart for 1929–2025. The bundled annual nominal GDP snapshot comes from [BEA via FRED (GDPA)](https://fred.stlouisfed.org/series/GDPA), updated April 9, 2026; billions are converted to trillions of current U.S. dollars for display. Use the year-range widget to explore a period, select the chart to customize it, or edit values in Datasets. **Load U.S. GDP** restores the snapshot. Use **Load example** for the revenue demo or upload a CSV/JSON file. Saving is explicit: **Save** sends the dashboard to the local SQLite example server. **Export document** creates a portable JSON file.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
pnpm benchmark
```

GitHub Actions runs on pull requests and pushes to `main`, with a manual run option.
The CI workflow uses Node.js 24 and the pnpm version pinned in `package.json`.
One job runs ESLint, typechecking, and the unit/integration tests; a separate job
builds the workspace and runs Chromium browser tests against the preview server
and an in-memory SQLite database. Failed browser runs retain an HTML report and
traces as the `playwright-results` artifact for seven days.

`pnpm lint` checks JavaScript and TypeScript with ESLint and typescript-eslint's
recommended rules. Generated builds and test reports are excluded. Run
`pnpm lint --fix` to apply available automatic fixes.

## Embed the complete editor

The workspace provides five packages: `@data-wysiwyg/data`, `@data-wysiwyg/document`, `@data-wysiwyg/worker`, `@data-wysiwyg/assistant`, and `@data-wysiwyg/react`. They are built locally and have not been published to a package registry.

```tsx
import { DashboardEditor, useDashboardState } from "@data-wysiwyg/react";
import { createDocument } from "@data-wysiwyg/document";
import "@data-wysiwyg/react/styles.css";

export function AnalyticsEditor() {
  const state = useDashboardState(createDocument);
  return <DashboardEditor {...state} />;
}
```

All editors accept `value: DashboardDocument` and `onChange(nextDocument)`. Pass the emitted object back as `value`. A different externally supplied document resets the full editor's session history and cancels obsolete work. If your host clones or asynchronously normalizes every emission, manage history yourself with the standalone components; object identity distinguishes controlled echoes from external replacements.

`useDashboardState` is ordinary in-memory React state. The editor never writes to localStorage, IndexedDB, a backend, or a remote dataset. Files and edits become part of the controlled document. Store it wherever your application needs:

```ts
import { serializeDocument, deserializeDocument } from "@data-wysiwyg/document";

const text = serializeDocument(document);
const restored = deserializeDocument(text);
```

Serialization validates structure and source tables. Invalid transformation dependencies remain representable so users can repair their documents; execution reports dataset and step errors without breaking unaffected widgets. Dates are stored as UTC ISO strings, missing values as `null`.

## Save dashboards through a host adapter

`@data-wysiwyg/document` exports `DashboardStore`, `DashboardRecords`, and six record types. React still edits a complete `DashboardDocument`; convert at the persistence boundary:

```ts
import {
  toDashboardRecords,
  fromDashboardRecords,
  type DashboardStore,
  type DashboardDocument,
} from "@data-wysiwyg/document";

async function saveAndLoad(store: DashboardStore, document: DashboardDocument) {
  const id = crypto.randomUUID(); // Retain this ID for subsequent saves.
  await store.save(toDashboardRecords(document, { id, name: "Revenue" }));
  const records = await store.load(id);
  return records ? fromDashboardRecords(records) : null;
}
```

| Record | Responsibility |
| --- | --- |
| `DashboardRecord` | ID, name, storage format version, ordered dataset catalog |
| `ItemRecord` | Widget ID, ordering, layout, chart reference or inline filter configuration |
| `ChartRecord` | Chart/KPI/table configuration and dataset binding |
| `TransformationRecord` | One step, with dataset ID, step ID, and position |
| `DatasetSnapshotRecord` | Source table, connector-usage reference, and successful-query provenance |
| `ConnectorUsageRecord` | Dataset's connection ID and current SQL definition |

All children belong to one dashboard. IDs are scoped by dashboard; transformation step IDs are additionally scoped by dataset. Item and Chart retain the widget ID. Snapshots and connector usages use dataset identity. The dataset catalog preserves names, ordering, and derived source references, including pipelines with zero steps. Step positions are contiguous from zero. A step consumes its predecessor's output, or its catalog source for the first step; joins retain their second dataset reference. Source rows are saved, while derived results are recomputed.

The current SQL may differ from the SQL that produced a snapshot. `ConnectorUsageRecord` stores the current definition; snapshot `lastRun` stores the executed connection, SQL, and completion time. A never-run usage can have no snapshot and loads as an empty source. A successful query returning zero rows still retains its schema and provenance. Opening saved data does not execute queries; the host resolves connection IDs to live connectors when users run them. Connector implementations and credentials are not serialized.

`DashboardStore` provides `list()` (IDs and names), `load(id)` (`null` when absent), `save(records)`, and idempotent `delete(id)`. Save must atomically replace that dashboard and its children, removing deleted records. Saves are last-write-wins without revision history. Implementations must return independent objects. `validateDashboardRecords`, `serializeDashboardRecords`, and `deserializeDashboardRecords` validate the storage format and assembly references. Broken execution dependencies remain representable for repair, matching document serialization. Existing `serializeDocument` / `deserializeDocument` keep their original portable format.

### Runnable SQLite example

Run `pnpm dev` to build the library and start Vite on port 5173 plus the local API on port 5174. Use the playground's dashboard name, **Save**, **Save As**, and **Open saved dashboard** controls. Saving captures current state; changes made during a save remain unsaved. Replacing unsaved work asks for confirmation. Errors retain the current editor contents. Existing undo is session-only.

The implementation lives in `examples/playground/server/store.ts` (six SQLite tables and transactions), `server/http.ts` (HTTP routes), and `src/storage.ts` (browser adapter). Structured payloads use JSON columns; identity, ownership, and ordering use relational columns. The SQLite dependency stays out of library packages.

- Default database: `examples/playground/.data/dashboards.sqlite` (ignored by Git).
- `DASHBOARD_DB_PATH`: override the database path, or use `:memory:` for an ephemeral example.
- `DASHBOARD_API_PORT`: override the API port; the Vite proxy uses the same setting.
- `pnpm dev:api`: run only the API; `pnpm --filter @data-wysiwyg/playground dev`: run only Vite.
- `pnpm build && pnpm preview`: serve the production build with the API.
- API: `GET /api/dashboards`; `GET`, `PUT`, and `DELETE /api/dashboards/:id`. Successful writes/deletes return 204; missing loads return 404; invalid saves return 400.

The example binds to loopback, accepts at most 64 MiB per save request, and has no authentication or execution logging. It is a local integration example; hosts provide production access control and resource limits. SQLite may print its runtime experimental-feature notice. Integration tests use temporary database files; browser tests use an isolated in-memory SQLite server.

## Compose your own UI

```tsx
import {
  DatasetEditor,
  PipelineEditor,
  ChartEditor,
  DashboardViewer,
  FileUpload,
  useEngine,
} from "@data-wysiwyg/react";

import type { DashboardDocument } from "@data-wysiwyg/document";

function CustomEditor({
  value,
  onChange,
  datasetId,
  widgetId,
}: {
  value: DashboardDocument;
  onChange: (document: DashboardDocument) => void;
  datasetId: string;
  widgetId: string;
}) {
  const engine = useEngine(value);
  return (
    <div className="dw-root">
      <FileUpload value={value} onChange={onChange} />
      <DatasetEditor
        value={value}
        onChange={onChange}
        datasetId={datasetId}
        client={engine.client}
        info={engine.result?.datasets[datasetId]}
      />
      <PipelineEditor
        value={value}
        onChange={onChange}
        datasetId={datasetId}
        datasets={engine.result?.datasets ?? {}}
      />
      <ChartEditor
        value={value}
        onChange={onChange}
        widgetId={widgetId}
        datasets={engine.result?.datasets ?? {}}
      />
    </div>
  );
}
```

Each editor can execute independently when no shared engine information is supplied. For composed screens, share `useEngine` as above to avoid duplicate computation. Wrap standalone controls in `.dw-root` to activate the default theme. `DatasetEditor` accepts `readOnly`; derived tables are always read-only. `PipelineEditor` operates on a derived dataset with `sourceId` and ordered `steps`. `ChartEditor` edits a widget's configuration; use `DashboardViewer` to display the result.

`DashboardViewer` provides a read-only layout and transient interactive filters; it never emits or persists changes. Replacing its input document clears those transient filters.

## Database connectors and SQL datasets

Register host-owned connectors in code. Select **Database query**, browse the schema, write SQL, and click **Run**. The playground's **Demo connector (fixture)** accepts only `SELECT * FROM demo.sales` (case-insensitive, with an optional trailing semicolon). It is a deterministic example, not a SQL engine. Disable **Enable demo connector** to try saved documents without a connection.

```tsx
import type { Connector, DatabaseSchema, TableData } from "@data-wysiwyg/data";
import { DashboardEditor, type Connection } from "@data-wysiwyg/react";

// Your host supplies these functions, usually through its authenticated backend.
declare function executeSQL(sql: string): Promise<TableData>;
declare function discoverDatabase(): Promise<DatabaseSchema>;

const connector: Connector = {
  query: executeSQL,
  discoverSchema: discoverDatabase,
};
const connections: readonly Connection[] = [
  { kind: "sql", id: "analytics", name: "Analytics database", connector },
];

// Inside your existing controlled editor host:
// <DashboardEditor {...state} connections={connections} />
```

`Connector` has exactly two methods: `query(sql: string): Promise<TableData>` and `discoverSchema(): Promise<DatabaseSchema>`. SQL is forwarded unchanged. Keep connection IDs and connector instances stable; IDs must be nonempty and unique. Connections and credentials are never serialized or sent to the dataframe worker. The host owns database credentials, authorization (including read-only database access), transport, timeouts, and resource limits.

```ts
const schema: DatabaseSchema = {
  tables: [{
    name: "orders",
    schema: "public",       // optional
    catalog: "analytics",  // optional
    kind: "table",         // "table" | "view"
    description: "Customer orders", // optional
    columns: [{
      id: "public.orders.total",
      name: "total",
      type: "number",      // existing DataType
      nullable: false,
      nativeType: "numeric", // optional display metadata
      description: "Order total", // optional
    }],
  }],
};
```

`DatabaseSchema`, `DatabaseTable`, and `DatabaseColumn` are exported from the data package. `DatabaseColumn` extends the existing `Column`; connectors map database values to our supported `string`, `number`, `boolean`, or `datetime` types, retaining the original spelling in optional `nativeType`. Keep discovery IDs stable. Query output column IDs must consistently identify the same logical field across runs, even when column order changes. Do not reuse positional IDs for different fields. Output names must be unique (use SQL aliases); row IDs must be unique within each result. Column IDs in query output need not match discovery IDs, because queries can alias or calculate fields.

The schema browser groups by catalog/schema, searches table and column names, and displays types, nullability, and descriptions. Discovery is cached per connection ID and connector instance for the editor session; **Refresh schema** reloads it. Discovery failures do not prevent manually entered SQL from running. Browsing does not query rows or generate SQL.

A query dataset is an ordinary source dataset with optional `query: DatasetQuery` metadata (exported from the document package). SQL metadata requires `kind: "sql"` and stores draft `connectionId` and `sql`, plus optional `lastRun: { kind: "sql", connectionId, sql, completedAt }`. SQL edits commit immediately to the controlled document; successful runs atomically update the snapshot and last-run metadata. Exported version-1 documents include both, so they reopen without a connector. No automatic execution occurs on load, undo, redo, discovery, or dashboard interaction.

Query results are read-only in both the dataset grid and `editSourceCell`. Create a derived dataset to transform them locally. Refresh preserves the dataset ID and compatible column bindings, and reports removed or type-changed output columns for repair. A failed run keeps the previous result. Empty successful results keep their columns and differ from an unrun draft. Missing connections disable execution while leaving snapshots usable. `DashboardViewer` needs no connectors.

Return the **complete** query result or reject; never silently truncate it. The editor validates data and rejects results above `executionOptions.maxRows` (default 1,000,000) before replacing the snapshot. The limit in effect when the response arrives applies, including changes made while a query is running. This check occurs after transfer, so the host must enforce server resource limits. There is no streaming or database cancellation method. One query per dataset can be in flight in an editor session; obsolete responses are discarded after changes or navigation. All chart/filter/transform interactions operate on the loaded data.

For composition, `QueryDatasetEditor` accepts `value`, `onChange`, `datasetId`, `connections`, `executionOptions`, and `className` (plus the shared controlled props). It renders the connection/schema/SQL controls; compose `DatasetEditor` below it to show results. Like the full editor, a standalone query editor treats a document not emitted through its callback as a replacement and discards obsolete execution. Use `.dw-root` for styling.

## Dataframe API

```ts
import { DataFrame, binary, col, lit } from "@data-wysiwyg/data";

const frame = DataFrame.fromRecords([
  { region: "North", revenue: 10 },
  { region: "North", revenue: 25 },
]);
const region = frame.columns.find((c) => c.name === "region")!.id;
const revenue = frame.columns.find((c) => c.name === "revenue")!.id;

const result = frame
  .filter(binary(">", col(revenue), lit(10)))
  .group(
    [region],
    [{ id: "total", name: "Total", op: "sum", column: revenue }],
  );

result.records(); // [{ region: 'North', Total: 25 }]
```

`editSourceCell(document, datasetId, rowId, columnId, value)` from the document package updates a source cell while sharing unaffected columns with the previous document.

Methods return new frames: `select`, `filter`, `sort`, `derive`, `edit`, `group`, `join`, and `sample`. `toJSON` returns an independent column-oriented snapshot; `page` returns a bounded slice. Source rows, columns, datasets, and steps have stable identifiers. Renaming a dataset or output column does not change its identifier. `stepColumns(columns, step, resolve)` infers output columns without processing rows, using the same ordering and type rules as the dataframe methods; `resolve(datasetId)` supplies the other dataset's columns for joins.

- Types: string, finite number, boolean, datetime, each nullable.
- Arithmetic requires numbers. Comparisons require compatible types. Null operands propagate null; filters retain only `true`. `isNull` explicitly selects missing values.
- Supported expression functions: `lower`, `upper`, `length`, `contains`, `not`, `isNull`. Expressions are serializable trees, never executable JavaScript.
- Aggregates: row count, non-null column count, sum, mean, min, max. Non-count aggregates return null for all-null or empty groups.
- Sorting is stable and puts nulls last in either direction.
- Inner and left equijoins preserve duplicate matches. Null keys never match. Right columns are namespaced by join step ID to preserve bindings. Key types must agree.
- Numeric conversion errors identify the row and column. CSV/JSON uploads infer types and allow overrides; JSON must be an array of flat records. CSV supports BOM, CRLF, quoted newlines and escaped quotes.

`importData(text, 'csv' | 'json', overrides?)`, `exportCSV(frame)`, and `exportJSON(frame)` work without React. For large imports use `EngineClient.import` so parsing runs off the UI thread. CSV has no schema metadata, so an export/reimport may infer different types; use document serialization for a lossless typed round trip.

## Workers and limits

The default `EngineClient` creates a module worker with `new URL('./runtime.js', import.meta.url)`. The Vite integration example exercises both development and production worker bundling. For other bundlers or CSP configurations, provide `workerFactory` to `DashboardEditor`, `DashboardViewer`, `FileUpload`, the standalone editors, or `useEngine`:

```ts
const workerFactory = () =>
  new Worker(new URL("./data-worker.ts", import.meta.url), { type: "module" });
// data-worker.ts: import '@data-wysiwyg/worker/runtime';
```

Keep the factory reference stable. `EngineClient.execute` reuses completed frames when dataset IDs, source data references, derived source IDs, step-array references, and the effective `maxRows` limit are unchanged. Title, color, legend, axis-label, and layout edits reuse widget results; query changes such as fields, aggregation, or filters send only widgets to the existing worker. Filter titles are reevaluated because they appear in error messages. Dataset names do not require regeneration.

Treat documents as immutable: replace source data or step arrays when changing their contents. Reconstructed data or step arrays conservatively trigger regeneration. Preparation changes, or a new execution before initial preparation completes, terminate obsolete work and rebuild frames. Superseded widget queries reject with `AbortError` without discarding frames or cancelling page reads. `import` and explicit `cancel` terminate the worker and clear its cache; `dispose` releases it. Requests are correlated by monotonically increasing IDs; React also rejects stale document revisions. `page` reads cached derived results in bounded slices. The low-level synchronous data API also works in Node.

V1 targets 100,000-row source datasets. `executionOptions.maxRows` defaults to 1,000,000 for intermediate/output rows, including join expansion. It is a row guard, not a byte-memory quota. The host should impose upload-size limits appropriate to its users and device budget. Imports must fit in browser memory.

Charts render at most 5,000 marks. Above that limit users must aggregate or explicitly enable evenly spaced sampling. Sampling affects rendering only. Table widgets show a labelled first-200-row preview; the virtualized dataset editor exposes every row. Category controls support up to 5,000 distinct values. Range controls require numeric columns.

Dashboard filters target a dataset ID and column ID, combine with AND, and run after that dataset's preparation but before chart aggregation. They do not alter source data or implicitly propagate to other dataset IDs.

## Customization

Override CSS variables under `.dw-root`: `--dw-accent`, `--dw-bg`, `--dw-surface`, `--dw-text`, `--dw-muted`, `--dw-border`, `--dw-radius`. Components accept `className`. Avoid global element overrides; library selectors are scoped.

`DashboardEditor.slots.toolbar({ value, onChange })` adds host actions. `slots.upload(open)` replaces the upload button while retaining parsing and schema preview. `FileUpload.renderTrigger(open)` exposes the same customization when used alone.

The dashboard supports drag/resize and keyboard-operable position/size fields, widget duplication/deletion, chart labels/colors/legends, shared category/range filters, and 50 in-memory undo steps. Undo snapshots structurally share unaffected source datasets. Repeated cell edits can still retain substantial data; the host should replace documents to establish a new history boundary when needed.

## Validation and performance

Unit tests cover dataframe results, immutability, conversion failures, document validation, joins, cycles, filtering, mark limits, controlled React coordination, history, worker failures, and cancellation. Playwright tests exercise file upload, source editing, joins, aggregation, chart creation, shared filtering, export/reimport and viewer integration.

A 100,000-row × 20-column fixture on Apple M1 Pro, macOS arm64, Node v25.2.1 measured 474 ms construction, 69 ms filtering, and 14 ms grouping in the initial benchmark. Run `pnpm benchmark` for current results; timings vary by hardware and workload and do not measure remote I/O or browser paint time.

Deferred: production database adapters, backend visual execution, accounts, TypeScript sandboxing, Excel, pivots, window functions, collaboration, chart cross-filtering, and Pandas method-for-method compatibility.

## GraphQL datasets and saved JavaScript

Register a host-owned GraphQL connection alongside SQL connections:

```ts
import type { GraphQLConnector } from "@data-wysiwyg/data";
import type { Connection } from "@data-wysiwyg/react";

// Your host implements transport, authentication, pagination and request limits.
declare const graphqlConnector: GraphQLConnector;
const connections: readonly Connection[] = [
  { kind: "graphql", id: "api", name: "Analytics API", connector: graphqlConnector },
];
```

`GraphQLConnector.execute({ query, variables, operationName })` returns a complete
GraphQL JSON response. Select **GraphQL query**, edit the query and variables JSON,
and write a synchronous JavaScript function body using `response`. Return `TableData`:

```js
const rows = response.data.sales;
return {
  columns: [
    { id: "region", name: "Region", type: "string" },
    { id: "revenue", name: "Revenue", type: "number" }
  ],
  rowIds: rows.map(row => String(row.id)),
  values: {
    region: rows.map(row => row.region),
    revenue: rows.map(row => row.revenue)
  }
};
```

Column IDs must remain stable across runs so transformations and charts retain
bindings. Row IDs must be unique nonempty strings. Return columns and empty value
arrays even for zero rows. Column types are `string`, `number`, `boolean`, and
`datetime`; cells are JSON scalar values or `null`, with dates represented as ISO
strings. Nested objects, functions, promises, cycles, and nonfinite numbers are
not valid table cells. The editor does not infer a table from a nested response.

**Run / Refresh** fetches and transforms; **Apply transformation** reuses the latest
accepted response without fetching. Changing only the JavaScript preserves that
response. Changing the connection, query, variables, or operation name clears it.
The cache lasts for the editor session, including dataset switches in the complete
editor, and is cleared when the host replaces the document. Removing a dataset or
replacing its connector also clears its response. A standalone editor's cache lasts
for that component's mounted lifetime.

Only query operations are executable; select an operation name for documents with
multiple operations. Nonempty GraphQL errors reject the response, including partial
data. Syntax errors, runtime errors, invalid tables, and exceeded limits preserve
the last successful snapshot. A transformation failure retains the accepted response
so the code can be repaired. There is no automatic execution on edit, load, or view.

The document and connector-usage records save query text, variables text (including
unfinished drafts), optional operation name, and transformation source. Snapshot
provenance records the exact successful definition, `fetchedAt`, and `completedAt`.
Raw responses and credentials are never saved. Connections, query definitions, and
last-run metadata require an explicit `kind: "sql"` or `kind: "graphql"`.
Consumers of the `DatasetQuery` and `Connection` unions should narrow by `kind`
before using protocol-specific fields.

JavaScript runs in a fresh QuickJS WebAssembly runtime in a disposable worker. It
has no network, browser globals, host callbacks, or imports. **Transformation options**
on `DashboardEditor` and `QueryDatasetEditor` are host-owned and are not saved:

```tsx
<DashboardEditor
  {...state}
  connections={connections}
  transformationOptions={{ timeoutMs: 5000, memoryLimitBytes: 64 * 1024 * 1024 }}
/>
```

The defaults are five seconds (including worker startup) and 64 MiB of total guest
WebAssembly memory. Memory includes runtime overhead, with a minimum of 16 MiB and
a maximum of 2 GiB, rounded down to WebAssembly pages. The guest heap is bounded;
these limits do not bound host-side response fetching, JSON copies, or saved tables.
The host still owns request/response size limits. The existing `executionOptions.maxRows`
controls accepted output rows. The worker and WebAssembly are loaded on first use;
Vite hosts should configure `worker: { format: "es" }`;
host bundlers must serve the package's worker and `.wasm` assets, and deployment CSP
must allow the worker and WebAssembly compilation. No native JavaScript `eval`
permission is required by the transformation code path.

The playground's **Demo GraphQL (fixture)** supports the starter sales query and
optional `minRevenue` variable. It is a deterministic fixture, not a GraphQL server.
Schema browsing, autocomplete, editor-configured pagination, and asynchronous
transformation code are deferred.

## Product catalog test app

Run `pnpm dev`, then open [the catalog](http://127.0.0.1:5173/catalog). This is a
read-only fictional retail app with a real GraphQL endpoint at
`POST /api/catalog/graphql`, backed by seven editable JSON fixture files in
`examples/playground/catalog/data/`:

| Collection | Records | Relationships |
| --- | ---: | --- |
| Products | 12 | Manufacturer, tags, stores, sale lines |
| Tags | 6 | Products |
| Stores | 4 | Location, assortment, transactions |
| Manufacturers | 4 | Location, products |
| Locations | 5 | Stores, manufacturers |
| Transactions | 16 | Store, individual sale lines |
| Individual sales | 38 | Product, transaction, quantity, historical unit price |

A transaction is a completed checkout; a sale is one product line in that checkout
and can have quantity greater than one. Fixtures total **$3,737.00 USD**. Money is
stored in integer cents and exposed by GraphQL in dollars. All data is fictional.
Edit the JSON files and restart `pnpm dev` to change it; there are no mutations.

The catalog browser supports search and clickable relationship details across all
seven collections. **GraphQL explorer** runs editable queries and variables against
the local endpoint, including aliases, fragments, filters, schema validation, and
introspection. The schema lives in `examples/playground/catalog/schema.graphql`.

Click **Analyze sales**, or **Load catalog sales** in the studio. Select **Catalog
sales** in Datasets and click **Run**. The preset queries nested product,
manufacturer, tag, transaction, store, and location fields, then transforms the
response into ten flat columns. Its dashboard shows revenue by manufacturer, total
revenue, and individual sales. No network request or transformation runs until Run.

Try these variables in the dataset editor:

```json
{ "storeId": "store-1", "minTotal": 100 }
```

This returns three SoHo sale lines totaling **$503**. Clear `storeId` and set
`minTotal` to `0` for all 38 lines. Change only the JavaScript and use **Apply
transformation** to reuse the fetched response. Save and reopen the dashboard to
verify the snapshot and saved code; raw responses remain session-only.

The catalog API starts with the existing local dashboard API, using
`DASHBOARD_API_PORT` (default 5174). Vite proxies `/api` in dev and preview.
`pnpm build && pnpm preview` serves the catalog at port 4173. The static fixture
connector remains available alongside the new **Product catalog · local GraphQL**
HTTP connector.

## Cube catalog service

The [Cube demo](examples/playground/cube/README.md) exposes the GraphQL catalog's
same JSON fixtures through a real Cube Core instance backed by PostgreSQL.
Run `pnpm dev:cube` with Docker running, then `pnpm test:cube` to verify results
against GraphQL. The API runs at `http://127.0.0.1:4000/cubejs-api/v1`.
This supplies the data service for the planned visual Cube connection.

## MCP datasets

MCP follows the GraphQL connector idiom: the host executes a request, and saved
JavaScript transforms the full JSON response into `TableData` using `response`.
Register a stable host-owned connection:

```ts
import type { MCPConnector } from "@data-wysiwyg/data";
import type { Connection } from "@data-wysiwyg/react";

declare const mcpConnector: MCPConnector;
const connections: readonly Connection[] = [
  { kind: "mcp", id: "tools", name: "Analytics tools", connector: mcpConnector },
];
```

`MCPConnector.execute({ name, arguments })` returns the full MCP tool result,
including `content`, optional `structuredContent`, and optional `isError`. The host
owns the MCP client, transport, authentication, tool access, pagination, and limits.
For an existing MCP client, implement `execute` by delegating to its `callTool`.
The editor does not discover tools or connect directly to servers.

Select **MCP tool**, enter **Tool name** and **Arguments (JSON)**, and write a
synchronous JavaScript transformation returning `TableData`. For example, use
`response.structuredContent.sales` with the sales transformation above, or parse
an appropriate text content block in your transformation. The full JSON result
is available; no automatic table inference is performed. The playground includes
a **Demo MCP (fixture)** connection with a `sales` tool and optional `minRevenue`
argument.

**Run / Refresh** executes and transforms. **Apply transformation** reuses the
latest accepted response without executing again. Editing the tool, arguments,
or connection invalidates that response; editing only JavaScript preserves it.
MCP uses the same cache lifecycle, execution limits, stable-column requirements,
and snapshot behavior as GraphQL. Tool results with `isError: true`, malformed
responses, and transformation failures preserve the last successful snapshot.
There is no automatic execution on edit, load, undo, redo, or view.

`MCPDatasetQuery` stores `kind: "mcp"`, `connectionId`, `tool`, `arguments` as draft
JSON text, and `transformation`. Successful provenance includes the executed
fields, `fetchedAt`, and `completedAt`. Documents and connector-usage records retain
unfinished drafts and snapshots; raw responses, clients, and credentials are not
serialized. Snapshots remain usable with an unavailable connection.

## Built-in dashboard assistant

The optional `@data-wysiwyg/assistant` package lets users chat to query connected
sources, prepare datasets, and construct editable dashboards. Enable it with the
`assistant` prop on `DashboardEditor`. Existing integrations remain unchanged when
that prop is omitted.

### Try OpenRouter in the playground

Run `pnpm dev`, expand **AI assistant · Connect OpenRouter**, paste your key,
and click **Connect assistant**. The example uses `openrouter/auto`
with no provider allowlist or fallback override. Try:

> Query the product catalog and build a sales dashboard with total revenue,
> revenue by store, a product table, and a store filter.

Then refine it: “Make the store chart wider” or “Add revenue by manufacturer.”
The assistant executes requests itself; no manual Run is needed. The SQL and MCP
connections are deterministic fixtures; Product catalog is a real local GraphQL
endpoint. SQL fixture queries are limited to `SELECT * FROM demo.sales`; the
assistant can use derived pipelines to aggregate its result.

Requests go directly from the browser to OpenRouter's chat-completions API using
streamed tool calls. The playground uses [OpenRouter Auto](https://openrouter.ai/docs/guides/routing/routers/auto-router)
to select the model, with automatic provider routing. The key stays in the adapter's memory, is cleared from the input
after connecting, and is released on disconnect/reload. It is never put in a build
environment variable, browser storage, dashboard document, or saved record. Do not
embed a shared application secret in a browser build; production hosts can supply
an authenticated backend adapter instead. Model charges and provider data handling
apply to the model and provider selected by OpenRouter.

### Host integration

The reusable assistant and React packages are provider-neutral. The host supplies
an `AssistantAdapter`; the library does not choose an AI provider, read its keys,
or call a model endpoint itself. The OpenRouter implementation lives only in
`examples/playground/src/openrouter.ts` and is imported by the playground's settings.
It is not exported by either library package.

```tsx
import { DashboardEditor, type AssistantAdapter } from "@data-wysiwyg/react";

// Keep this adapter stable across renders. The host implements this endpoint
// using its chosen AI provider and returns the AssistantAdapter response shape.
const assistant: AssistantAdapter = {
  async complete({ messages, tools, signal }) {
    const response = await fetch("/api/assistant/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, tools }),
      signal,
    });
    if (!response.ok) throw new Error(`Assistant request failed (${response.status}).`);
    return response.json();
  },
};
// <DashboardEditor {...state} connections={connections} assistant={assistant} />
```

`AssistantAdapter.complete({ messages, tools, signal, onText })` returns
`{ content, toolCalls?, providerMetadata? }`. A tool call has `id`, `name`, and JSON
`arguments` text. Messages have `role`, `content`, optional `toolCalls`, and
`toolCallId` for results. Stream text through `onText`; returning only the final
content also works. Propagate `signal` to the model request. Preserve opaque
`providerMetadata` across tool rounds when your provider requires continuation
data; it is not displayed or saved. The playground's OpenRouter adapter handles its reasoning
continuation metadata automatically; the runtime passes this opaque field through
without interpreting provider-specific keys.

A backend adapter receives messages/tool definitions, calls the selected provider,
and returns text and tool requests in this contract. The browser runtime executes
those requests through the host's registered connectors and submits results in the
next model round. Connector clients and credentials are not part of the model
context. The host still owns transport authentication, authorization, pagination,
request timeouts and size limits for its data services.

Add optional assistant metadata to each connection:

```ts
// SQL: the host must enforce read-only permissions, e.g. a read-only database role.
const sqlConnection = {
  kind: "sql", id: "analytics", name: "Analytics", connector: sqlConnector,
  assistant: { readOnly: true, dialect: "PostgreSQL", description: "Revenue in USD" },
};
// GraphQL: supply SDL (introspection can be converted to SDL by the host).
const graphqlConnection = {
  kind: "graphql", id: "catalog", name: "Catalog", connector: graphqlConnector,
  assistant: { schema: schemaSDL, description: "Completed transactions only" },
};
// MCP: explicit host allowlist. Only designated read tools may be called.
const mcpConnection = {
  kind: "mcp", id: "tools", name: "Sales tools", connector: mcpConnector,
  assistant: { tools: [{
    name: "sales", description: "Returns structuredContent.sales",
    inputSchema: { type: "object", properties: { minRevenue: { type: "number" } } },
    readOnly: true,
  }] },
};
```

Use the exported `Connection` types to type these objects. Connections without
assistant metadata continue to work in the visual editor and are reported as
unavailable to the assistant. SQL uses existing `discoverSchema()`. GraphQL
operations are checked to be queries before execution. MCP requests are checked
against the host allowlist; the host/tool server validates tool-specific inputs.
SQL read-only enforcement belongs to the host, not a SQL prefix heuristic.

### Editing, context, and limits

The assistant can inspect current datasets and their computed columns, page through
full source results, execute queries, create source/derived datasets, and upsert or
remove charts, KPIs, tables, filters, and layout. Query responses are retained in
memory so failed JavaScript transformations can be repaired without refetching.
GraphQL/MCP transformations use the same QuickJS sandbox and limits as manual
editing. SQL/JSON results retain the same saved query definitions and provenance.

Related changes commit as one validated, undoable batch. Failed execution or new
widget errors reject the batch. A changed document revision prevents overwriting
intervening user edits; the assistant can inspect and retry. Existing unrelated
broken items remain repairable. Saving remains explicit. Loading, viewing, undo,
and redo never trigger assistant queries.

Only one turn runs per editor. **Stop** cancels model requests and prevents late
connector responses from applying changes. A connector request already running may
finish on its host because the existing connector interface has no abort signal.
Any earlier successful batches remain applied and undoable.

Chat is session-only, survives ordinary editing and undo, and resets on external
document replacement, adapter changes, or editor unmount. The model receives the
last six conversational exchanges plus the current turn's tool transcript; it
re-inspects the live dashboard for subsequent edits. Full authorized data is
accessible through paging rather than automatically sending entire datasets.
Raw response pages are limited to 12,000 characters, dataset pages to 100 rows,
and turns to 20 tool calls. Up to 20 query results are retained within a total budget of
64 MiB of UTF-8 JSON text; the host should enforce smaller source-response budgets where
appropriate. Model responses are limited to 2 MiB. These are execution/context
limits, not an access policy.

Tests use deterministic adapters and intercepted OpenRouter streams; no real keys
or paid model requests are needed. Browser tests exercise all three source types,
the live catalog, transformation execution, dashboard refinement, and undo/redo.
