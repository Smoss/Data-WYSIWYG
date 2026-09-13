import {
  binaryOps,
  functionDefinitions,
  functionNames,
  lit,
  type BinaryOp,
  type Column,
  type Expression,
} from "@data-wysiwyg/data";
import { ColumnSelect } from "./ColumnSelect.js";
import { ExpressionEditor } from "./ExpressionEditor.js";
const literalDefaults = {
  string: "",
  number: 0,
  boolean: true,
  null: null,
} as const;
type Props<K extends Expression["kind"]> = {
  value: Extract<Expression, { kind: K }>;
  onChange: (value: Expression) => void;
  columns: readonly Column[];
  depth: number;
};
export function ColumnExpressionControls({
  value,
  onChange,
  columns,
}: Props<"column">) {
  return (
    <ColumnSelect
      columns={columns}
      value={value.column}
      onChange={(column) => onChange({ ...value, column })}
    />
  );
}
export function LiteralExpressionControls({
  value,
  onChange,
}: Props<"literal">) {
  return (
    <>
      <label>
        Value type
        <select
          value={value.value === null ? "null" : typeof value.value}
          onChange={(e) =>
            onChange(
              lit(
                literalDefaults[e.target.value as keyof typeof literalDefaults],
              ),
            )
          }
        >
          {Object.keys(literalDefaults).map((t) => (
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
  );
}
export function BinaryExpressionControls({
  value,
  onChange,
  columns,
  depth,
}: Props<"binary">) {
  return (
    <>
      <label>
        Operator
        <select
          value={value.op}
          onChange={(e) =>
            onChange({ ...value, op: e.target.value as BinaryOp })
          }
        >
          {binaryOps.map((op) => (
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
  );
}
export function CallExpressionControls({
  value,
  onChange,
  columns,
  depth,
}: Props<"call">) {
  return (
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
                functionDefinitions[fn].arity === 2
                  ? [value.args[0] ?? lit(""), lit("")]
                  : [value.args[0] ?? lit("")],
            });
          }}
        >
          {functionNames.map((fn) => (
            <option key={fn}>{fn}</option>
          ))}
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
  );
}
