# Data WYSIWYG

An embeddable React library for visual dataset preparation and dashboards, backed by a standalone TypeScript dataframe engine. The example application demonstrates integration; application state and persistence belong to the host.

## Local HTML documentation

Open [docs/index.html](docs/index.html) directly in your browser. The local guide includes API references, integration recipes, searchable sections, copy buttons, and print styles. No server or internet connection is required.

## Run the workspace

Requires Node.js 22+ and pnpm 11.

```sh
pnpm install
pnpm dev
```

The example starts at http://127.0.0.1:5173 with an editable U.S. GDP chart for 1929–2025. The bundled annual nominal GDP snapshot comes from [BEA via FRED (GDPA)](https://fred.stlouisfed.org/series/GDPA), updated April 9, 2026; billions are converted to trillions of current U.S. dollars for display. Use the year-range widget to explore a period, select the chart to customize it, or edit values in Datasets. **Load U.S. GDP** restores the snapshot. Use **Load example** for the revenue demo or upload a CSV/JSON file. Nothing is sent to a server or saved automatically; export your document to keep your work.

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
pnpm benchmark
```

## Embed the complete editor

The workspace provides four packages: `@data-wysiwyg/data`, `@data-wysiwyg/document`, `@data-wysiwyg/worker`, and `@data-wysiwyg/react`. They are built locally and have not been published to a package registry.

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
  { id: "analytics", name: "Analytics database", connector },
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

A query dataset is an ordinary source dataset with optional `query: DatasetQuery` metadata (exported from the document package). Metadata stores draft `connectionId` and `sql`, plus optional `lastRun: { connectionId, sql, completedAt }`. SQL drafts commit on blur or Run; successful runs atomically update the snapshot and last-run metadata. Exported version-1 documents include both, so they reopen without a connector. Old documents load in the updated library; older library releases do not preserve query metadata. No automatic execution occurs on load, undo, redo, discovery, or dashboard interaction.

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

Deferred: built-in database adapters, backend visual execution, persistence, accounts, TypeScript sandboxing, Excel, pivots, window functions, collaboration, chart cross-filtering, and Pandas method-for-method compatibility.
