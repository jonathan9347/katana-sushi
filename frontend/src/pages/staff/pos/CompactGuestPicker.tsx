import { Minus, Plus } from "lucide-react";

type Props = {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  valueLabel: string;
  decreaseLabel: string;
  increaseLabel: string;
  disabled?: boolean;
  onChange: (value: number) => void;
};

export default function CompactGuestPicker({
  label,
  value,
  minimum,
  maximum,
  valueLabel,
  decreaseLabel,
  increaseLabel,
  disabled = false,
  onChange
}: Props) {
  return (
    <div className="pos-headcount-control">
      <span>{label}</span>
      <span className="pos-headcount-stepper" role="group" aria-label={label}>
        <button
          type="button"
          aria-label={decreaseLabel}
          disabled={disabled || value <= minimum}
          onClick={() => onChange(Math.max(value - 1, minimum))}
        >
          <Minus aria-hidden="true" />
        </button>
        <output aria-label={valueLabel} aria-live="polite">{value}</output>
        <button
          type="button"
          aria-label={increaseLabel}
          disabled={disabled || value >= maximum}
          onClick={() => onChange(Math.min(value + 1, maximum))}
        >
          <Plus aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
