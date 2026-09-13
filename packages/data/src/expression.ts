import {
  arithmeticOps,
  booleanOps,
  functionDefinitions,
  type ArithmeticOp,
  type BinaryOp,
  type BooleanOp,
  type ComparisonOp,
  type FunctionName,
} from "./definitions.js";
import type { Cell, Expression } from "./index.js";
type PresentCell = Exclude<Cell, null>;
function evaluateArithmetic(
  op: ArithmeticOp,
  left: PresentCell,
  right: PresentCell,
): Cell {
  if (typeof left !== "number" || typeof right !== "number")
    throw new Error("Arithmetic requires numbers");
  let result: number;
  switch (op) {
    case "+":
      result = left + right;
      break;
    case "-":
      result = left - right;
      break;
    case "*":
      result = left * right;
      break;
    case "/":
      result = right === 0 ? NaN : left / right;
      break;
  }
  return Number.isFinite(result) ? result : null;
}
function evaluateBoolean(
  op: BooleanOp,
  left: PresentCell,
  right: PresentCell,
): Cell {
  if (typeof left !== "boolean" || typeof right !== "boolean")
    throw new Error("Logical operators require booleans");
  return op === "and" ? left && right : left || right;
}
function evaluateComparison(
  op: ComparisonOp,
  left: PresentCell,
  right: PresentCell,
): Cell {
  switch (op) {
    case "==":
      return left === right;
    case "!=":
      return left !== right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
  }
}
function evaluateBinary(op: BinaryOp, left: Cell, right: Cell): Cell {
  if (left === null || right === null) return null;
  if ((booleanOps as readonly string[]).includes(op))
    return evaluateBoolean(op as BooleanOp, left, right);
  if (op !== "==" && op !== "!=" && typeof left !== typeof right)
    throw new Error("Operands must have matching types");
  if ((arithmeticOps as readonly string[]).includes(op))
    return evaluateArithmetic(op as ArithmeticOp, left, right);
  return evaluateComparison(op as ComparisonOp, left, right);
}
function evaluateCall(fn: FunctionName, args: Cell[]): Cell {
  const { arity } = functionDefinitions[fn];
  if (args.length !== arity) throw new Error(`${fn} needs ${arity} arguments`);
  if (fn === "isNull") return args[0] === null;
  if (args.some((value) => value === null)) return null;
  if (fn === "not") {
    if (typeof args[0] !== "boolean") throw new Error("not requires a boolean");
    return !args[0];
  }
  const first = args[0];
  if (typeof first !== "string") throw new Error(`${fn} requires a string`);
  switch (fn) {
    case "lower":
      return first.toLowerCase();
    case "upper":
      return first.toUpperCase();
    case "length":
      return first.length;
    case "contains":
      return first.includes(String(args[1]));
  }
}
export function evaluate(expr: Expression, get: (id: string) => Cell): Cell {
  switch (expr.kind) {
    case "column":
      return get(expr.column);
    case "literal":
      return expr.value;
    case "call":
      return evaluateCall(
        expr.fn,
        expr.args.map((arg) => evaluate(arg, get)),
      );
    // Both operands are evaluated eagerly, including boolean operations.
    case "binary":
      return evaluateBinary(
        expr.op,
        evaluate(expr.left, get),
        evaluate(expr.right, get),
      );
    default:
      throw new Error("Invalid expression");
  }
}
