import type { Column, Expression } from "@data-wysiwyg/data";
import {
  BinaryExpressionControls,
  CallExpressionControls,
  ColumnExpressionControls,
  LiteralExpressionControls,
} from "./ExpressionControls.js";
import { createExpression } from "./pipeline-model.js";
const MAX_EXPRESSION_DEPTH = 8;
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
              createExpression(e.target.value as Expression["kind"], columns),
            )
          }
        >
          <option value="column">Column</option>
          <option value="literal">Value</option>
          <option value="binary" disabled={depth >= MAX_EXPRESSION_DEPTH}>
            Operation
          </option>
          <option value="call" disabled={depth >= MAX_EXPRESSION_DEPTH}>
            Function
          </option>
        </select>
      </label>
      {value.kind === "column" && (
        <ColumnExpressionControls
          value={value}
          onChange={onChange}
          columns={columns}
          depth={depth}
        />
      )}
      {value.kind === "literal" && (
        <LiteralExpressionControls
          value={value}
          onChange={onChange}
          columns={columns}
          depth={depth}
        />
      )}
      {value.kind === "binary" && (
        <BinaryExpressionControls
          value={value}
          onChange={onChange}
          columns={columns}
          depth={depth}
        />
      )}
      {value.kind === "call" && (
        <CallExpressionControls
          value={value}
          onChange={onChange}
          columns={columns}
          depth={depth}
        />
      )}
    </div>
  );
}
