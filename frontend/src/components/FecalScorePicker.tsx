import { FECAL_SCORES } from "shared/constants/fecalScore.ts";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { pickerPillClassName as pillClassName } from "./pickerPill";

export interface FecalScoreValue {
  scores: number[];
  empty: boolean;
}

interface FecalScorePickerProps {
  value: FecalScoreValue;
  onChange: (value: FecalScoreValue) => void;
}

const EMPTY = "empty";

// Several scores can be picked at once. "None" (no bowel movement — stored as
// fecalEmpty) is mutually exclusive with
// them: picking it clears the scores, and picking a score clears it. Nothing
// selected means "not recorded".
export function nextFecalScoreValue(current: FecalScoreValue, next: string[]): FecalScoreValue {
  const pickedEmpty = !current.empty && next.includes(EMPTY);
  if (pickedEmpty) return { scores: [], empty: true };
  const scores = next
    .filter((v) => v !== EMPTY)
    .map(Number)
    .sort((a, b) => a - b);
  return { scores, empty: scores.length === 0 && next.includes(EMPTY) };
}

export default function FecalScorePicker({ value, onChange }: FecalScorePickerProps) {
  const selected = value.empty ? [EMPTY] : value.scores.map(String);
  return (
    <ToggleGroup
      type="multiple"
      variant="outline"
      aria-label="Fecal score"
      className="flex-wrap"
      value={selected}
      onValueChange={(next) => onChange(nextFecalScoreValue(value, next))}
    >
      <ToggleGroupItem value={EMPTY} className={pillClassName}>
        None
      </ToggleGroupItem>
      {FECAL_SCORES.map((score) => (
        <ToggleGroupItem key={score} value={String(score)} className={`${pillClassName} w-9`}>
          {score}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
