export const dataTypes = ["string", "number", "boolean", "datetime"] as const;
export type DataType = (typeof dataTypes)[number];
export const arithmeticOps = ["+", "-", "*", "/"] as const;
export const comparisonOps = ["==", "!=", ">", ">=", "<", "<="] as const;
export const booleanOps = ["and", "or"] as const;
export const binaryOps = [
  ...arithmeticOps,
  ...comparisonOps,
  ...booleanOps,
] as const;
export type ArithmeticOp = (typeof arithmeticOps)[number];
export type ComparisonOp = (typeof comparisonOps)[number];
export type BooleanOp = (typeof booleanOps)[number];
export type BinaryOp = (typeof binaryOps)[number];
export const functionNames = [
  "lower",
  "upper",
  "length",
  "contains",
  "not",
  "isNull",
] as const;
export type FunctionName = (typeof functionNames)[number];
export const functionDefinitions = {
  lower: { arity: 1 },
  upper: { arity: 1 },
  length: { arity: 1 },
  contains: { arity: 2 },
  not: { arity: 1 },
  isNull: { arity: 1 },
} as const satisfies Record<FunctionName, { arity: number }>;
export const aggregateOps = ["count", "sum", "mean", "min", "max"] as const;
export type AggregateOp = (typeof aggregateOps)[number];
export const aggregateDefinitions = {
  count: { requiresColumn: false, numericInput: false, outputType: "number" },
  sum: { requiresColumn: true, numericInput: true, outputType: "number" },
  mean: { requiresColumn: true, numericInput: true, outputType: "number" },
  min: { requiresColumn: true, numericInput: false, outputType: "input" },
  max: { requiresColumn: true, numericInput: false, outputType: "input" },
} as const satisfies Record<
  AggregateOp,
  {
    requiresColumn: boolean;
    numericInput: boolean;
    outputType: "number" | "input";
  }
>;
export const joinModes = ["inner", "left"] as const;
export type JoinMode = (typeof joinModes)[number];
export const importFormats = ["csv", "json"] as const;
export type ImportFormat = (typeof importFormats)[number];
export const stepKinds = [
  "select",
  "filter",
  "sort",
  "derive",
  "group",
  "join",
] as const;
export const DEFAULT_MAX_ROWS = 1_000_000;

export const isImportFormat = (
  format: string | undefined,
): format is ImportFormat =>
  (importFormats as readonly (string | undefined)[]).includes(format);
