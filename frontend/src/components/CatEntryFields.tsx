import { useWatch } from "react-hook-form";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import FecalScorePicker from "./FecalScorePicker";
import PeePicker from "./PeePicker";
import FoodAmountPicker from "./FoodAmountPicker";
import ErrorMessage from "./ErrorMessage";
import MidDaySnacksNote from "./MidDaySnacksNote";
import { ShiftType } from "shared/constants/shiftType.ts";
import type { ShiftReportFormApi } from "../lib/shiftReportForm";

interface CatEntryFieldsProps {
  form: ShiftReportFormApi;
  index: number;
}

/** The editable fields of an individual cat entry, shown in CatEntryCard's Edit dialog. */
export default function CatEntryFields({ form, index }: CatEntryFieldsProps) {
  const { control, register, setValue, formState } = form;
  const base = `catEntries.${index}` as const;
  // Individual and group entries share an index space, so the union's error
  // type doesn't narrow; read it as a plain map of field → message.
  const errors = formState.errors.catEntries?.[index] as
    Record<string, { message?: string; root?: { message?: string } } | undefined> | undefined;

  const fecalScores = useWatch({ control, name: `${base}.fecalScores` as const }) ?? [];
  const fecalEmpty = useWatch({ control, name: `${base}.fecalEmpty` as const }) ?? false;
  const pee = useWatch({ control, name: `${base}.pee` as const });
  const dryFoodAmount = useWatch({ control, name: `${base}.dryFoodAmount` as const });
  const wetFoodAmount = useWatch({ control, name: `${base}.wetFoodAmount` as const });
  const isMidDay = useWatch({ control, name: "shiftType" }) === ShiftType.MidDay;

  return (
    <div className="space-y-4">
      <input type="hidden" {...register(`${base}.catId` as const)} />
      <ErrorMessage message={errors?.catId?.message} />

      <div className="space-y-2">
        <Label>Fecal Score</Label>
        <FecalScorePicker
          value={{ scores: fecalScores, empty: fecalEmpty }}
          onChange={(v) => {
            setValue(`${base}.fecalEmpty` as const, v.empty, { shouldDirty: true });
            setValue(`${base}.fecalScores` as const, v.scores, { shouldValidate: true });
          }}
        />
        <ErrorMessage message={errors?.fecalScores?.message} />
      </div>

      <div className="space-y-2">
        <Label>Pee</Label>
        <PeePicker
          value={pee}
          onChange={(v) => setValue(`${base}.pee` as const, v, { shouldValidate: true })}
        />
        <ErrorMessage message={errors?.pee?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${base}.peePoopNotes`}>Pee/Poop Notes (optional)</Label>
        <Textarea
          id={`${base}.peePoopNotes`}
          className="min-h-16"
          {...register(`${base}.peePoopNotes` as const)}
        />
      </div>

      <div className="space-y-2">
        <Label>Dry Food</Label>
        <FoodAmountPicker
          aria-label="Dry food amount"
          value={dryFoodAmount}
          onChange={(v) => setValue(`${base}.dryFoodAmount` as const, v, { shouldValidate: true })}
        />
        <ErrorMessage message={errors?.dryFoodAmount?.message} />
      </div>

      {isMidDay ? (
        <MidDaySnacksNote />
      ) : (
        <div className="space-y-2">
          <Label>Wet Food</Label>
          <FoodAmountPicker
            aria-label="Wet food amount"
            value={wetFoodAmount}
            onChange={(v) =>
              setValue(`${base}.wetFoodAmount` as const, v, { shouldValidate: true })
            }
          />
          <ErrorMessage message={errors?.wetFoodAmount?.message} />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor={`${base}.foodNotes`}>Food Notes (optional)</Label>
        <Textarea
          id={`${base}.foodNotes`}
          className="min-h-16"
          {...register(`${base}.foodNotes` as const)}
        />
      </div>
    </div>
  );
}
