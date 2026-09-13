import { stepKinds, type Step } from "@data-wysiwyg/data";
import type { DatasetInfo } from "@data-wysiwyg/worker";
import { useMemo } from "react";
import { StepContainer } from "./StepContainer.js";
import { StepControls } from "./StepControls.js";
import { createStep, moveStep, pipelineColumns } from "./pipeline-model.js";
import { useEngine, type ControlledProps } from "./state.js";
export { ColumnSelect } from "./ColumnSelect.js";
export { ExpressionEditor } from "./ExpressionEditor.js";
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
  const { inputs, columns } = pipelineColumns(
    allInfo[ds.sourceId]?.columns ?? [],
    ds.steps,
    (id) => allInfo[id]?.columns ?? [],
  );
  function add(kind: Step["kind"]) {
    if (ds?.kind !== "derived") return;
    update([...ds.steps, createStep(kind, columns, value.datasets, datasetId)]);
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
          <StepContainer
            key={s.id}
            step={s}
            index={i}
            count={ds.steps.length}
            onMove={(direction) => update(moveStep(ds.steps, i, direction))}
            onRemove={() => update(ds.steps.filter((t) => t.id !== s.id))}
          >
            <StepControls
              s={s}
              cs={cs}
              change={change}
              value={value}
              ds={ds}
              allInfo={allInfo}
            />
          </StepContainer>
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
          {stepKinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      {allInfo[ds.id]?.error && <p role="alert">{allInfo[ds.id].error}</p>}
    </section>
  );
}
