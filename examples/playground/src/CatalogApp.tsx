import { useEffect, useState } from "react";
import type { JSONValue } from "@data-wysiwyg/data";
import { catalogConnector } from "./catalog-connection";
import { catalogSalesQuery } from "./catalog-document";
import "./catalog.css";
type Row = { id: string; [key: string]: JSONValue };
type Entity =
  | "products"
  | "tags"
  | "stores"
  | "manufacturers"
  | "locations"
  | "transactions"
  | "sales";
type Catalog = Record<Entity, Row[]>;
const entities: {
  id: Entity;
  name: string;
  description: string;
  columns: string[];
}[] = [
  {
    id: "products",
    name: "Products",
    description: "Everyday essentials, made by four independent manufacturers.",
    columns: ["name", "sku", "manufacturer", "tags", "price", "active"],
  },
  {
    id: "tags",
    name: "Tags",
    description: "Collections that connect products across the catalog.",
    columns: ["name", "products"],
  },
  {
    id: "stores",
    name: "Stores",
    description: "Four stores, each with its own assortment and transactions.",
    columns: ["name", "location", "products", "transactions"],
  },
  {
    id: "manufacturers",
    name: "Manufacturers",
    description: "The makers behind the catalog, and where they are based.",
    columns: ["name", "location", "products"],
  },
  {
    id: "locations",
    name: "Locations",
    description: "Store neighborhoods and manufacturer locations.",
    columns: ["name", "city", "region", "country", "stores", "manufacturers"],
  },
  {
    id: "transactions",
    name: "Transactions",
    description:
      "Completed checkouts. Each contains individual sale line items.",
    columns: ["id", "store", "occurredAt", "paymentMethod", "sales", "total"],
  },
  {
    id: "sales",
    name: "Individual sales",
    description:
      "One product line per sale, with its quantity and historical price.",
    columns: ["id", "product", "transaction", "quantity", "unitPrice", "total"],
  },
];
const browseQuery = `query CatalogBrowser {
  products { id name sku description price active manufacturer { id name } tags { id name } stores { id name } }
  tags { id name color products { id name } }
  stores { id name location { id name city } products { id name } transactions { id total } }
  manufacturers { id name website location { id name city } products { id name } }
  locations { id name city region country stores { id name } manufacturers { id name } }
  transactions { id occurredAt paymentMethod currency total store { id name } sales { id quantity total } }
  sales { id quantity unitPrice total product { id name } transaction { id occurredAt store { id name } } }
}`;
const money = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n,
  );
function display(value: JSONValue | undefined, key = ""): string {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "Active" : "Archived";
  if (
    typeof value === "number" &&
    ["price", "unitPrice", "total"].includes(key)
  )
    return money(value);
  if (Array.isArray(value))
    return value.map((v) => display(v)).join(", ") || "—";
  if (typeof value === "object") return String(value.name ?? value.id ?? "—");
  if (key === "occurredAt")
    return new Date(String(value)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return String(value).replaceAll("_", " ");
}
function label(key: string) {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
}
export function CatalogApp() {
  const [data, setData] = useState<Catalog>();
  const [error, setError] = useState("");
  const [active, setActive] = useState<Entity>("products");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Row>();
  const [explorer, setExplorer] = useState(false);
  const [query, setQuery] = useState(catalogSalesQuery);
  const [variables, setVariables] = useState('{ "minTotal": 100 }');
  const [result, setResult] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let live = true;
    catalogConnector
      .execute({ query: browseQuery, variables: {} })
      .then((response) => {
        if (!live) return;
        if (response.errors?.length)
          throw new Error(response.errors.map((e) => e.message).join("; "));
        setData(response.data as unknown as Catalog);
      })
      .catch((e) => {
        if (live) setError(String(e.message));
      });
    return () => {
      live = false;
    };
  }, []);
  const config = entities.find((e) => e.id === active)!;
  const rows = (data?.[active] ?? []).filter((row) =>
    Object.values(row).some((v) =>
      display(v).toLowerCase().includes(search.toLowerCase()),
    ),
  );
  function navigate(entity: Entity, row?: Row) {
    setActive(entity);
    setSearch("");
    setSelected(row);
  }
  function relation(value: JSONValue): React.ReactNode {
    if (!value || typeof value !== "object") return display(value);
    if (Array.isArray(value))
      return value.length
        ? value.map((v, i) => <span key={i}>{relation(v)} </span>)
        : "—";
    const target = entities.find((e) =>
      data?.[e.id].some((r) => r.id === value.id),
    );
    const row = target && data?.[target.id].find((r) => r.id === value.id);
    return target && row ? (
      <button className="catalog-link" onClick={() => navigate(target.id, row)}>
        {display(value)}
      </button>
    ) : (
      display(value)
    );
  }
  async function runQuery() {
    setPending(true);
    setResult("");
    try {
      const parsed = JSON.parse(variables);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw Error("Variables must be a JSON object.");
      const response = await catalogConnector.execute({
        query,
        variables: parsed,
      });
      setResult(JSON.stringify(response, null, 2));
    } catch (e) {
      setResult(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="catalog-app">
      <header className="catalog-header">
        <div>
          <span className="eyebrow">COMMON GOODS / CATALOG LAB</span>
          <h1>
            Small catalog.
            <br />
            <em>Connected data.</em>
          </h1>
          <p>A fictional retail business, ready to explore and analyze.</p>
        </div>
        <div className="catalog-actions">
          <button
            onClick={() => setExplorer(!explorer)}
            aria-expanded={explorer}
          >
            GraphQL explorer
          </button>
          <a className="catalog-primary" href="/?example=catalog">
            Analyze sales ↗
          </a>
          <a href="/">Data studio</a>
        </div>
      </header>
      {error && (
        <p role="alert">
          {error}{" "}
          <button onClick={() => window.location.reload()}>Retry</button>
        </p>
      )}
      <section className="catalog-metrics" aria-label="Catalog overview">
        {[
          ["Products", data?.products.length],
          ["Stores", data?.stores.length],
          ["Transactions", data?.transactions.length],
          [
            "Sales revenue",
            data
              ? money(
                  data.transactions.reduce(
                    (sum, t) => sum + Number(t.total),
                    0,
                  ),
                )
              : undefined,
          ],
        ].map(([name, value]) => (
          <div key={name}>
            <span>{name}</span>
            <strong>{value ?? "…"}</strong>
          </div>
        ))}
      </section>
      {explorer && (
        <section className="catalog-explorer" aria-label="GraphQL explorer">
          <div>
            <h2>Ask the catalog</h2>
            <p>
              Queries run against <code>/api/catalog/graphql</code>. Try
              variables, aliases, fragments, or nested relationships.
            </p>
            <label htmlFor="catalog-query">Query</label>
            <textarea
              id="catalog-query"
              rows={14}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <label htmlFor="catalog-variables">Variables</label>
            <textarea
              id="catalog-variables"
              rows={3}
              value={variables}
              onChange={(e) => setVariables(e.target.value)}
            />
            <button
              className="catalog-primary"
              disabled={pending}
              onClick={() => void runQuery()}
            >
              {pending ? "Running…" : "Run query"}
            </button>
          </div>
          <div>
            <h2>Response</h2>
            <pre aria-label="Query response">
              {result || "Run a query to see its JSON response."}
            </pre>
          </div>
        </section>
      )}
      <div className="catalog-workspace">
        <nav aria-label="Catalog entities">
          <span className="catalog-nav-title">COLLECTIONS</span>
          {entities.map((e) => (
            <button
              key={e.id}
              aria-current={active === e.id ? "page" : undefined}
              onClick={() => navigate(e.id)}
            >
              <span>{e.name}</span>
              <small>{data?.[e.id].length ?? "…"}</small>
            </button>
          ))}
          <p>
            Static JSON fixtures
            <br />
            Real GraphQL queries
          </p>
        </nav>
        <main>
          <div className="catalog-table-heading">
            <div>
              <h2>{config.name}</h2>
              <p>{config.description}</p>
            </div>
            <label>
              Search {config.name.toLowerCase()}
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a record…"
              />
            </label>
          </div>
          {!data ? (
            <p role="status">
              {error
                ? "Catalog unavailable. Start the local API and retry."
                : "Loading catalog…"}
            </p>
          ) : (
            <>
              <div className="catalog-table-scroll">
                <table aria-label={config.name}>
                  <thead>
                    <tr>
                      {config.columns.map((c) => (
                        <th key={c}>{label(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className={selected?.id === row.id ? "selected" : ""}
                      >
                        {config.columns.map((c, i) => (
                          <td key={c}>
                            {i === 0 ? (
                              <button
                                className="catalog-record"
                                onClick={() => setSelected(row)}
                              >
                                {display(row[c], c)}
                              </button>
                            ) : (
                              <span
                                className={
                                  c === "active"
                                    ? `catalog-badge ${row.active ? "" : "archived"}`
                                    : ""
                                }
                              >
                                {display(row[c], c)}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="catalog-count" role="status">
                {rows.length} of {data[active].length} records · Prices in USD
              </p>
            </>
          )}
          {selected && (
            <section className="catalog-detail" aria-label="Record details">
              <div className="catalog-detail-heading">
                <div>
                  <span className="eyebrow">{selected.id}</span>
                  <h2>{display(selected.name ?? selected.id)}</h2>
                </div>
                <button onClick={() => setSelected(undefined)}>
                  Close details
                </button>
              </div>
              <dl>
                {Object.entries(selected).map(([key, value]) => (
                  <div key={key}>
                    <dt>{label(key)}</dt>
                    <dd>
                      {value && typeof value === "object"
                        ? relation(value)
                        : display(value, key)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </main>
      </div>
      <footer className="catalog-footer">
        <span>7 collections · September 2026 sample data · Read only</span>
        <span>
          Transactions are checkouts; individual sales are their product line
          items.
        </span>
      </footer>
    </div>
  );
}
