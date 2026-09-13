import { joinModes, type JoinMode } from "@data-wysiwyg/data";
import {
  aggregateDefinitions,
  aggregateOps,
  dataTypes,
  uid,
  type Column,
  type DataType,
  type Step,
} from "@data-wysiwyg/data";
import type { Dataset } from "@data-wysiwyg/document";
import type { DatasetInfo } from "@data-wysiwyg/worker";
import { ColumnSelect } from "./ColumnSelect.js";
import { ExpressionEditor } from "./ExpressionEditor.js";
const derivedColumnTypes = [dataTypes[1], dataTypes[0], ...dataTypes.slice(2)];
type StepProps<K extends Step["kind"] = Step["kind"]> = {
  s: Extract<Step, { kind: K }>;
  cs: readonly Column[];
  change: (step: Step) => void;
  value: { datasets: Dataset[] };
  ds: Dataset;
  allInfo: Record<string, DatasetInfo>;
};
function SelectStepControls({ s, cs, change }: StepProps<"select">) {
  return (
    <>
      {cs.map((c) => (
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
    </>
  );
}
function FilterStepControls({ s, cs, change }: StepProps<"filter">) {
  return (
    <ExpressionEditor
      columns={cs}
      value={s.expression}
      onChange={(expression) => change({ ...s, expression })}
    />
  );
}
function SortStepControls({ s, cs, change }: StepProps<"sort">) {
  return (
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
          onChange={(e) => change({ ...s, descending: e.target.checked })}
        />
        Descending
      </label>
    </>
  );
}
function DeriveStepControls({ s, cs, change }: StepProps<"derive">) {
  return (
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
          {derivedColumnTypes.map((t) => (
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
  );
}
function GroupStepControls({ s, cs, change }: StepProps<"group">) {
  return (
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
      {s.aggregates.map((a, index) => (
        <AggregateEditor
          key={a.id}
          a={a}
          cs={cs}
          onChange={(next) =>
            change({
              ...s,
              aggregates: s.aggregates.map((item, itemIndex) =>
                itemIndex === index ? next : item,
              ),
            })
          }
          onRemove={() =>
            change({
              ...s,
              aggregates: s.aggregates.filter((item) => item.id !== a.id),
            })
          }
        />
      ))}
      <button
        type="button"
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
  );
}
function JoinStepControls({
  s,
  cs,
  change,
  value,
  ds,
  allInfo,
}: StepProps<"join">) {
  return (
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
          onChange={(e) => change({ ...s, how: e.target.value as JoinMode })}
        >
          {[...joinModes].reverse().map((mode) => (
            <option key={mode} value={mode}>
              {mode === "left" ? "Left" : "Inner"}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
export function StepControls(props: StepProps) {
  const { s } = props;
  switch (s.kind) {
    case "select":
      return <SelectStepControls {...props} s={s} />;
    case "filter":
      return <FilterStepControls {...props} s={s} />;
    case "sort":
      return <SortStepControls {...props} s={s} />;
    case "derive":
      return <DeriveStepControls {...props} s={s} />;
    case "group":
      return <GroupStepControls {...props} s={s} />;
    case "join":
      return <JoinStepControls {...props} s={s} />;
  }
}
function AggregateEditor({
  a,
  cs,
  onChange,
  onRemove,
}: {
  a: import("@data-wysiwyg/data").Aggregate;
  cs: readonly Column[];
  onChange: (aggregate: import("@data-wysiwyg/data").Aggregate) => void;
  onRemove: () => void;
}) {
  return (
    <div className="dw-aggregate" key={a.id}>
      <label>
        Output name
        <input
          value={a.name}
          onChange={(e) => onChange({ ...a, name: e.target.value })}
        />
      </label>
      <label>
        Aggregate
        <select
          value={a.op}
          onChange={(e) =>
            onChange({ ...a, op: e.target.value as typeof a.op })
          }
        >
          {aggregateOps.map((op) => (
            <option key={op}>{op}</option>
          ))}
        </select>
      </label>
      <ColumnSelect
        label="Aggregate column"
        optional={!aggregateDefinitions[a.op].requiresColumn}
        columns={cs}
        value={a.column}
        onChange={(column) => onChange({ ...a, column: column || undefined })}
      />
      <button type="button" onClick={() => onRemove()}>
        Remove aggregate
      </button>
    </div>
  );
}
