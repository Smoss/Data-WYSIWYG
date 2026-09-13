import type { Column } from "@data-wysiwyg/data";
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
