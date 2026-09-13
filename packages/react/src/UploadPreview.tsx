import { dataTypes, type DataType, type TableData } from "@data-wysiwyg/data";
const UPLOAD_PREVIEW_ROWS = 5;
export function UploadPreview({
  preview,
  overrides,
  onOverride,
}: {
  preview: TableData;
  overrides: Record<string, DataType>;
  onOverride: (column: string, type: DataType) => void;
}) {
  return (
    <>
      <p>
        {preview.rowIds.length.toLocaleString()} rows · {preview.columns.length}{" "}
        columns
      </p>
      <div className="dw-table-scroll">
        <table>
          <thead>
            <tr>
              {preview.columns.map((c) => (
                <th key={c.id}>
                  {c.name}
                  <select
                    aria-label={`Type for ${c.name}`}
                    value={
                      Object.hasOwn(overrides, c.name)
                        ? overrides[c.name]
                        : c.type
                    }
                    onChange={(e) =>
                      onOverride(c.name, e.target.value as DataType)
                    }
                  >
                    {dataTypes.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.rowIds.slice(0, UPLOAD_PREVIEW_ROWS).map((id, i) => (
              <tr key={id}>
                {preview.columns.map((c) => (
                  <td key={c.id}>{String(preview.values[c.id][i] ?? "∅")}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
