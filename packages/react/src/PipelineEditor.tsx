import { useMemo } from "react";
import {
  uid,
  joinColumns,
  col,
  lit,
  binary,
  type Column,
  type Expression,
  type Step,
  type DataType,
  type BinaryOp,
} from "@data-wysiwyg/data";
import type { DatasetInfo } from "@data-wysiwyg/worker";
import { useEngine, type ControlledProps } from "./state.js";
export function ColumnSelect({
  columns,
  value,
  onChange,
  label = "Column",
  optional = false,
}: {
  columns: readonly Column[];
  value?: string;
  onChange: (id: string) => void;
  label?: string;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{optional ? "None" : "Choose column"}</option>
        {columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
        {value && !columns.some((c) => c.id === value) && (
          <option value={value}>Missing: {value}</option>
        )}
      </select>
    </label>
  );
}
export function ExpressionEditor({
  value,
  onChange,
  columns,
  depth = 0,
}: {
  value: Expression;
  onChange: (e: Expression) => void;
  columns: readonly Column[];
  depth?: number;
}) {
  return (
    <div className="dw-expression">
      <label>
        Expression
        <select
          aria-label="Expression kind"
          value={value.kind}
          onChange={(e) =>
            onChange(
              e.target.value === "column"
                ? col(columns[0]?.id ?? "")
                : e.target.value === "literal"
                  ? lit(0)
                  : e.target.value === "binary"
                    ? binary("+", col(columns[0]?.id ?? ""), lit(0))
                    : {
                        kind: "call",
                        fn: "lower",
                        args: [col(columns[0]?.id ?? "")],
                      },
            )
          }
        >
          <option value="column">Column</option>
          <option value="literal">Value</option>
          <option value="binary" disabled={depth >= 8}>
            Operation
          </option>
          <option value="call" disabled={depth >= 8}>
            Function
          </option>
        </select>
      </label>
      {value.kind === "column" && (
        <ColumnSelect
          columns={columns}
          value={value.column}
          onChange={(column) => onChange({ ...value, column })}
        />
      )}
      {value.kind === "literal" && (
        <>
          <label>
            Value type
            <select
              value={value.value === null ? "null" : typeof value.value}
              onChange={(e) =>
                onChange(
                  lit(
                    e.target.value === "number"
                      ? 0
                      : e.target.value === "boolean"
                        ? true
                        : e.target.value === "null"
                          ? null
                          : "",
                  ),
                )
              }
            >
              {["string", "number", "boolean", "null"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {value.value !== null &&
            (typeof value.value === "boolean" ? (
              <label>
                Value
                <select
                  value={String(value.value)}
                  onChange={(e) => onChange(lit(e.target.value === "true"))}
                >
                  <option>true</option>
                  <option>false</option>
                </select>
              </label>
            ) : (
              <label>
                Value
                <input
                  aria-label="Literal value"
                  type={typeof value.value === "number" ? "number" : "text"}
                  value={value.value}
                  onChange={(e) =>
                    onChange(
                      lit(
                        typeof value.value === "number"
                          ? Number(e.target.value)
                          : e.target.value,
                      ),
                    )
                  }
                />
              </label>
            ))}
        </>
      )}
      {value.kind === "binary" && (
        <>
          <label>
            Operator
            <select
              value={value.op}
              onChange={(e) =>
                onChange({ ...value, op: e.target.value as BinaryOp })
              }
            >
              {[
                "+",
                "-",
                "*",
                "/",
                "==",
                "!=",
                ">",
                ">=",
                "<",
                "<=",
                "and",
                "or",
              ].map((op) => (
                <option key={op}>{op}</option>
              ))}
            </select>
          </label>
          <div className="dw-operands">
            <ExpressionEditor
              depth={depth + 1}
              columns={columns}
              value={value.left}
              onChange={(left) => onChange({ ...value, left })}
            />
            <ExpressionEditor
              depth={depth + 1}
              columns={columns}
              value={value.right}
              onChange={(right) => onChange({ ...value, right })}
            />
          </div>
        </>
      )}
      {value.kind === "call" && (
        <>
          <label>
            Function
            <select
              value={value.fn}
              onChange={(e) => {
                const fn = e.target.value as Extract<
                  Expression,
                  { kind: "call" }
                >["fn"];
                onChange({
                  ...value,
                  fn,
                  args:
                    fn === "contains"
                      ? [value.args[0] ?? lit(""), lit("")]
                      : [value.args[0] ?? lit("")],
                });
              }}
            >
              {["lower", "upper", "length", "contains", "not", "isNull"].map(
                (fn) => (
                  <option key={fn}>{fn}</option>
                ),
              )}
            </select>
          </label>
          {value.args.map((a, i) => (
            <ExpressionEditor
              key={i}
              depth={depth + 1}
              columns={columns}
              value={a}
              onChange={(arg) =>
                onChange({
                  ...value,
                  args: value.args.map((e, n) => (n === i ? arg : e)),
                })
              }
            />
          ))}
        </>
      )}
    </div>
  );
}
export interface PipelineEditorProps extends ControlledProps {
  datasetId: string;
  datasets?: Record<string, DatasetInfo>;
}
export function PipelineEditor({
  value,
  onChange,
  datasetId,
  datasets,
  className = "",
  workerFactory,
  executionOptions,
}: PipelineEditorProps) {
  const ownEngine = useEngine(
    value,
    workerFactory,
    executionOptions,
    !datasets,
  );
  datasets = datasets ?? ownEngine.result?.datasets ?? {};
  const ds = value.datasets.find((d) => d.id === datasetId);
  const allInfo = useMemo(
    () =>
      Object.fromEntries(
        value.datasets.map((d) => [
          d.id,
          datasets[d.id] ?? {
            columns: d.kind === "source" ? d.data.columns : [],
            length: d.kind === "source" ? d.data.rowIds.length : 0,
          },
        ]),
      ),
    [value.datasets, datasets],
  );
  if (!ds || ds.kind !== "derived")
    return (
      <p className="dw-empty">
        Create a derived dataset to prepare data without changing the source.
      </p>
    );
  function update(steps: Step[]) {
    if (ds?.kind === "derived")
      onChange({
        ...value,
        datasets: value.datasets.map((d) =>
          d.id === ds.id ? { ...ds, steps } : d,
        ),
      });
  }
  let columns: Column[] = [...(allInfo[ds.sourceId]?.columns ?? [])];
  const inputs = ds.steps.map((s) => {
    const input = columns;
    if (s.kind === "select")
      columns = columns.filter((c) => s.columns.includes(c.id));
    if (s.kind === "derive")
      columns = [...columns.filter((c) => c.id !== s.column.id), s.column];
    if (s.kind === "group")
      columns = [
        ...columns.filter((c) => s.keys.includes(c.id)),
        ...s.aggregates.map((a) => ({
          id: a.id,
          name: a.name,
          type:
            (a.op === "min" || a.op === "max"
              ? columns.find((c) => c.id === a.column)?.type
              : "number") ?? ("number" as DataType),
        })),
      ];
    if (s.kind === "join")
      columns = [
        ...columns,
        ...joinColumns(columns, allInfo[s.datasetId]?.columns ?? [], s.id),
      ];
    return input;
  });
  function add(kind: Step["kind"]) {
    const id = uid(),
      first = columns[0]?.id ?? "";
    const s: Step =
      kind === "select"
        ? { id, kind, columns: columns.map((c) => c.id) }
        : kind === "filter"
          ? { id, kind, expression: binary("==", col(first), lit("")) }
          : kind === "sort"
            ? { id, kind, column: first, descending: false }
            : kind === "derive"
              ? {
                  id,
                  kind,
                  column: { id: uid(), name: "Calculated", type: "number" },
                  expression: binary(
                    "*",
                    col(columns.find((c) => c.type === "number")?.id ?? first),
                    lit(2),
                  ),
                }
              : kind === "group"
                ? {
                    id,
                    kind,
                    keys: first ? [first] : [],
                    aggregates: [{ id: uid(), name: "Count", op: "count" }],
                  }
                : {
                    id,
                    kind,
                    datasetId:
                      value.datasets.find((d) => d.id !== datasetId)?.id ?? "",
                    left: first,
                    right: "",
                    how: "left",
                  };
    update([...(ds?.kind === "derived" ? ds.steps : []), s]);
  }
  return (
    <section
      className={`dw-pipeline ${className}`}
      aria-label="Pipeline editor"
    >
      <h3>Prepare {ds.name}</h3>
      <label>
        Source dataset
        <select
          value={ds.sourceId}
          onChange={(e) =>
            onChange({
              ...value,
              datasets: value.datasets.map((d) =>
                d.id === ds.id ? { ...ds, sourceId: e.target.value } : d,
              ),
            })
          }
        >
          {value.datasets
            .filter((d) => d.id !== ds.id)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
      </label>
      {ds.steps.map((s, i) => {
        const cs = inputs[i],
          change = (step: Step) =>
            update(ds.steps.map((t) => (t.id === s.id ? step : t)));
        return (
          <section
            className="dw-step"
            key={s.id}
            aria-label={`Step ${i + 1} ${s.kind}`}
          >
            <header>
              <strong>
                {i + 1}. {s.kind}
              </strong>
              <span>
                <button
                  aria-label={`Move step ${i + 1} up`}
                  disabled={!i}
                  onClick={() => {
                    const a = [...ds.steps];
                    [a[i - 1], a[i]] = [a[i], a[i - 1]];
                    update(a);
                  }}
                >
                  ↑
                </button>
                <button
                  aria-label={`Move step ${i + 1} down`}
                  disabled={i === ds.steps.length - 1}
                  onClick={() => {
                    const a = [...ds.steps];
                    [a[i + 1], a[i]] = [a[i], a[i + 1]];
                    update(a);
                  }}
                >
                  ↓
                </button>
                <button
                  aria-label={`Remove step ${i + 1}`}
                  onClick={() => update(ds.steps.filter((t) => t.id !== s.id))}
                >
                  Remove
                </button>
              </span>
            </header>
            {s.kind === "select" &&
              cs.map((c) => (
                <label className="dw-inline" key={c.id}>
                  <input
                    type="checkbox"
                    checked={s.columns.includes(c.id)}
                    onChange={(e) =>
                      change({
                        ...s,
                        columns: e.target.checked
                          ? [...s.columns, c.id]
                          : s.columns.filter((id) => id !== c.id),
                      })
                    }
                  />
                  {c.name}
                </label>
              ))}
            {s.kind === "filter" && (
              <ExpressionEditor
                columns={cs}
                value={s.expression}
                onChange={(expression) => change({ ...s, expression })}
              />
            )}
            {s.kind === "sort" && (
              <>
                <ColumnSelect
                  columns={cs}
                  value={s.column}
                  onChange={(column) => change({ ...s, column })}
                />
                <label className="dw-inline">
                  <input
                    type="checkbox"
                    checked={s.descending}
                    onChange={(e) =>
                      change({ ...s, descending: e.target.checked })
                    }
                  />
                  Descending
                </label>
              </>
            )}
            {s.kind === "derive" && (
              <>
                <label>
                  Column name
                  <input
                    value={s.column.name}
                    onChange={(e) =>
                      change({
                        ...s,
                        column: { ...s.column, name: e.target.value },
                      })
                    }
                  />
                </label>
                <label>
                  Column type
                  <select
                    value={s.column.type}
                    onChange={(e) =>
                      change({
                        ...s,
                        column: {
                          ...s.column,
                          type: e.target.value as DataType,
                        },
                      })
                    }
                  >
                    {["number", "string", "boolean", "datetime"].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <ExpressionEditor
                  columns={cs}
                  value={s.expression}
                  onChange={(expression) => change({ ...s, expression })}
                />
              </>
            )}
            {s.kind === "group" && (
              <>
                <fieldset>
                  <legend>Group by</legend>
                  {cs.map((c) => (
                    <label className="dw-inline" key={c.id}>
                      <input
                        type="checkbox"
                        checked={s.keys.includes(c.id)}
                        onChange={(e) =>
                          change({
                            ...s,
                            keys: e.target.checked
                              ? [...s.keys, c.id]
                              : s.keys.filter((k) => k !== c.id),
                          })
                        }
                      />
                      {c.name}
                    </label>
                  ))}
                </fieldset>
                {s.aggregates.map((a, j) => (
                  <div className="dw-aggregate" key={a.id}>
                    <label>
                      Output name
                      <input
                        value={a.name}
                        onChange={(e) =>
                          change({
                            ...s,
                            aggregates: s.aggregates.map((v, n) =>
                              n === j ? { ...v, name: e.target.value } : v,
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      Aggregate
                      <select
                        value={a.op}
                        onChange={(e) =>
                          change({
                            ...s,
                            aggregates: s.aggregates.map((v, n) =>
                              n === j
                                ? { ...v, op: e.target.value as typeof a.op }
                                : v,
                            ),
                          })
                        }
                      >
                        {["count", "sum", "mean", "min", "max"].map((op) => (
                          <option key={op}>{op}</option>
                        ))}
                      </select>
                    </label>
                    <ColumnSelect
                      label="Aggregate column"
                      optional={a.op === "count"}
                      columns={cs}
                      value={a.column}
                      onChange={(column) =>
                        change({
                          ...s,
                          aggregates: s.aggregates.map((v, n) =>
                            n === j ? { ...v, column: column || undefined } : v,
                          ),
                        })
                      }
                    />
                    <button
                      onClick={() =>
                        change({
                          ...s,
                          aggregates: s.aggregates.filter((v) => v.id !== a.id),
                        })
                      }
                    >
                      Remove aggregate
                    </button>
                  </div>
                ))}
                <button
                  onClick={() =>
                    change({
                      ...s,
                      aggregates: [
                        ...s.aggregates,
                        { id: uid(), name: "Count", op: "count" },
                      ],
                    })
                  }
                >
                  Add aggregate
                </button>
              </>
            )}
            {s.kind === "join" && (
              <>
                <label>
                  Join dataset
                  <select
                    value={s.datasetId}
                    onChange={(e) =>
                      change({ ...s, datasetId: e.target.value, right: "" })
                    }
                  >
                    {value.datasets
                      .filter((d) => d.id !== ds.id)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                </label>
                <ColumnSelect
                  label="Left key"
                  columns={cs}
                  value={s.left}
                  onChange={(left) => change({ ...s, left })}
                />
                <ColumnSelect
                  label="Right key"
                  columns={allInfo[s.datasetId]?.columns ?? []}
                  value={s.right}
                  onChange={(right) => change({ ...s, right })}
                />
                <label>
                  Join type
                  <select
                    value={s.how}
                    onChange={(e) =>
                      change({ ...s, how: e.target.value as "inner" | "left" })
                    }
                  >
                    <option value="left">Left</option>
                    <option value="inner">Inner</option>
                  </select>
                </label>
              </>
            )}
          </section>
        );
      })}
      <label>
        Add transformation
        <select
          aria-label="Add transformation"
          value=""
          onChange={(e) => {
            if (e.target.value) add(e.target.value as Step["kind"]);
          }}
        >
          <option value="">Choose a step…</option>
          {["select", "filter", "sort", "derive", "group", "join"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {allInfo[ds.id]?.error && <p role="alert">{allInfo[ds.id].error}</p>}
    </section>
  );
}
