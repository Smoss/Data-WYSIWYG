import type { Step } from "@data-wysiwyg/data";
import type { ReactNode } from "react";
export function StepContainer({
  step,
  index,
  count,
  onMove,
  onRemove,
  children,
}: {
  step: Step;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <section className="dw-step" aria-label={`Step ${index + 1} ${step.kind}`}>
      <header>
        <strong>
          {index + 1}. {step.kind}
        </strong>
        <span>
          <button
            type="button"
            aria-label={`Move step ${index + 1} up`}
            disabled={!index}
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`Move step ${index + 1} down`}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label={`Remove step ${index + 1}`}
            onClick={onRemove}
          >
            Remove
          </button>
        </span>
      </header>
      {children}
    </section>
  );
}
