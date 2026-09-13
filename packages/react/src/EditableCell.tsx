import type { Cell } from "@data-wysiwyg/data";
export function EditableCell({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: Cell | undefined;
  onCommit: (value: Cell) => void;
}) {
  function commit(input: HTMLInputElement): void {
    const previous = String(value ?? "");
    if (input.value === previous) return;
    try {
      onCommit(input.value === "" ? null : input.value);
    } catch {
      input.value = previous;
    } // The parent reports the edit error.
  }
  return (
    <input
      aria-label={label}
      defaultValue={String(value ?? "")}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      onBlur={(event) => commit(event.currentTarget)}
    />
  );
}
