import { AssistantSettings } from "./AssistantSettings";
import type { AssistantAdapter } from "@data-wysiwyg/react";
import { CatalogApp } from "./CatalogApp";
import { catalogDocument } from "./catalog-document";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  DashboardEditor,
  DashboardViewer,
  useDashboardState,
} from "@data-wysiwyg/react";
import { DataFrame, exportCSV } from "@data-wysiwyg/data";
import {
  createDocument,
  createSource,
  createWidget,
  deserializeDocument,
  serializeDocument,
  type DashboardDocument,
} from "@data-wysiwyg/document";
import "@data-wysiwyg/react/styles.css";
import "./style.css";
import { demoConnections } from "./connector";
import { gdpDocument } from "./gdp";
import { useSavedDashboard } from "./SavedDashboards";
function sample(): DashboardDocument {
  const source = createSource(
    "Monthly revenue",
    DataFrame.fromRecords([
      { month: "Jan", revenue: 18400, expenses: 11200, region: "North" },
      { month: "Feb", revenue: 22100, expenses: 13800, region: "North" },
      { month: "Mar", revenue: 19800, expenses: 12100, region: "South" },
      { month: "Apr", revenue: 28700, expenses: 15100, region: "South" },
      { month: "May", revenue: 32400, expenses: 16800, region: "North" },
      { month: "Jun", revenue: 38100, expenses: 18400, region: "South" },
    ]).toJSON(),
  );
  const bar = createWidget("bar", source.id);
  Object.assign(bar, {
    title: "Revenue by month",
    x: "c0",
    y: "c1",
    xLabel: "Month",
    layout: { x: 0, y: 0, w: 8, h: 5 },
  });
  const kpi = createWidget("kpi", source.id);
  Object.assign(kpi, {
    title: "Total revenue",
    y: "c1",
    aggregate: "sum",
    layout: { x: 8, y: 0, w: 4, h: 5 },
  });
  const line = createWidget("line", source.id);
  Object.assign(line, {
    title: "Operating expenses",
    x: "c0",
    y: "c2",
    color: "#6366f1",
    layout: { x: 0, y: 5, w: 8, h: 5 },
  });
  const filter = createWidget("category-filter", source.id);
  Object.assign(filter, {
    title: "Region",
    filter: { column: "c3" },
    layout: { x: 8, y: 5, w: 4, h: 3 },
  });
  return { version: 1, datasets: [source], widgets: [bar, kpi, line, filter] };
}
function download(text: string, name: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function App() {
  const [assistant, setAssistant] = useState<AssistantAdapter>();
  const state = useDashboardState(() =>
    new URLSearchParams(window.location.search).get("example") === "catalog"
      ? catalogDocument()
      : gdpDocument(),
  );
  const persistence = useSavedDashboard(state.value, state.onChange);
  const [connectionsEnabled, setConnectionsEnabled] = useState(true);
  const [view, setView] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <header className="example-header">
        <div>
          <span className="eyebrow">DATA STUDIO / VISUAL WORKSPACE</span>
          <h1>
            Your data. Your perspective.
            <br />
            <em>Edit it. See it.</em>
          </h1>
          <p>
            Select a chart to customize it. Edit values in Datasets, or preview
            your dashboard.
          </p>
        </div>
        <div className="example-actions">
          <label>
            <input
              type="checkbox"
              checked={connectionsEnabled}
              onChange={(e) => setConnectionsEnabled(e.target.checked)}
            />
            Enable demo connector
          </label>
          <a href="/catalog">Product catalog ↗</a>
          <button
            onClick={() => {
              if (persistence.replace(catalogDocument(), "Catalog sales"))
                setView(false);
            }}
          >
            Load catalog sales
          </button>
          <button
            onClick={() => {
              if (persistence.replace(gdpDocument(), "U.S. GDP"))
                setView(false);
            }}
          >
            Load U.S. GDP
          </button>
          <button
            onClick={() => persistence.replace(sample(), "Monthly revenue")}
          >
            Load example
          </button>
          <button
            onClick={() => {
              if (persistence.replace(createDocument())) setView(false);
            }}
          >
            New document
          </button>
          <button onClick={() => setView(!view)}>
            {view ? "Edit" : "Preview"}
          </button>
          <button
            onClick={() =>
              download(serializeDocument(state.value), "dashboard.json")
            }
          >
            Export document
          </button>
          <label className="example-file">
            Open document
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                try {
                  const f = e.target.files?.[0];
                  if (f)
                    persistence.replace(
                      deserializeDocument(await f.text()),
                      f.name.replace(/\.json$/i, ""),
                    );
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            />
          </label>
        </div>
      </header>
      {persistence.controls}
      <AssistantSettings onChange={setAssistant} />
      {state.value.datasets.some((d) => d.id === "catalog-sales") ? (
        <aside className="source-note">
          <strong>Product catalog · live local GraphQL</strong>
          <span>
            Open Datasets → Catalog sales and click Run to fetch 38 individual
            sales. Edit the transformation, then Apply transformation to reuse
            the response.
          </span>
          <a href="/catalog">Browse all seven collections ↗</a>
        </aside>
      ) : (
        <aside className="source-note">
          <strong>U.S. GDP dataset · 1929–2025</strong>
          <span>
            Annual nominal GDP, in trillions of current U.S. dollars. Not
            adjusted for inflation.
          </span>
          <span>
            Original data:{" "}
            <a
              href="https://fred.stlouisfed.org/series/GDPA"
              target="_blank"
              rel="noreferrer"
            >
              BEA via FRED · GDPA ↗
            </a>{" "}
            · updated April 9, 2026. Bundled snapshot; edits are local.
          </span>
        </aside>
      )}
      {error && <p role="alert">{error}</p>}
      {view ? (
        <DashboardViewer value={state.value} />
      ) : (
        <DashboardEditor
          {...state}
          assistant={assistant}
          connections={connectionsEnabled ? demoConnections : []}
          slots={{
            toolbar: ({ value }) => (
              <button
                disabled={!value.datasets.some((d) => d.kind === "source")}
                onClick={() => {
                  const ds = value.datasets.find((d) => d.kind === "source");
                  if (ds?.kind === "source")
                    download(
                      exportCSV(new DataFrame(ds.data)),
                      `${ds.name}.csv`,
                      "text/csv",
                    );
                }}
              >
                Export CSV
              </button>
            ),
          }}
        />
      )}
      <footer className="example-footer">
        <span>@data-wysiwyg/react</span>
        <span>
          Save stores this dashboard in the local SQLite example server.
        </span>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {window.location.pathname === "/catalog" ? <CatalogApp /> : <App />}
  </React.StrictMode>,
);
