import { useFieldArray, useWatch } from "react-hook-form";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import FoodAmountPicker from "./FoodAmountPicker";
import FecalScorePicker from "./FecalScorePicker";
import PeePicker from "./PeePicker";
import CollarDot from "./CollarDot";
import ErrorMessage from "./ErrorMessage";
import type { Cat } from "./CatsTable";
import MidDaySnacksNote from "./MidDaySnacksNote";
import { ShiftType } from "shared/constants/shiftType.ts";
import type { ShiftReportFormApi } from "../lib/shiftReportForm";

interface KennelMatesCatEntryFieldsProps {
  form: ShiftReportFormApi;
  index: number;
  cats: Cat[];
}

function KennelMatesCatDetailFields({
  form,
  entryIndex,
  detailIndex,
  cat,
}: {
  form: ShiftReportFormApi;
  entryIndex: number;
  detailIndex: number;
  cat: Cat;
}) {
  const { control, register, setValue, formState } = form;
  const base = `catEntries.${entryIndex}.catDetails.${detailIndex}` as const;
  const wetFoodError = (
    formState.errors.catEntries?.[entryIndex] as
      { catDetails?: { wetFoodAmount?: { message?: string } }[] } | undefined
  )?.catDetails?.[detailIndex]?.wetFoodAmount?.message;
  const wetFoodAmount = useWatch({ control, name: `${base}.wetFoodAmount` as const });
  const isMidDay = useWatch({ control, name: "shiftType" }) === ShiftType.MidDay;

  return (
    // A plain heading rather than a <legend>: browsers draw a legend on the
    // box's top border, which cut the name off.
    <div
      role="group"
      aria-labelledby={`${base}.heading`}
      className="space-y-2 rounded-md border border-input/60 bg-muted/30 p-3"
    >
      <h3
        id={`${base}.heading`}
        className="flex min-w-0 items-center gap-1.5 text-base font-semibold text-brand"
      >
        <span className="truncate">{cat.name}</span>
        <CollarDot color={cat.collarColor} />
      </h3>
      {!isMidDay && (
        <div className="space-y-1">
          <Label>Wet Food</Label>
          <FoodAmountPicker
            aria-label={`${cat.name} wet food amount`}
            value={wetFoodAmount}
            onChange={(v) =>
              setValue(`${base}.wetFoodAmount` as const, v, { shouldValidate: true })
            }
          />
          <ErrorMessage message={wetFoodError} />
        </div>
      )}
      <div className="space-y-1">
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

/** The editable fields of a group cat entry, shown in CatEntryCard's Edit dialog. */
export default function KennelMatesCatEntryFields({
  form,
  index,
  cats,
}: KennelMatesCatEntryFieldsProps) {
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
  const isMidDay = useWatch({ control, name: "shiftType" }) === ShiftType.MidDay;

  const { fields: detailFields } = useFieldArray({
    control,
    name: `${base}.catDetails` as const,
  });

  return (
    <div className="space-y-4">
      <input type="hidden" {...register(`${base}.kennelMatesId` as const)} />
      <ErrorMessage
        message={
          errors?.kennelMatesId?.message ??
          errors?.catDetails?.message ??
          errors?.catDetails?.root?.message
        }
      />

      {/* One heading for the shared answers instead of "(shared)" on each label. */}
      <h4 className="pt-1 text-sm font-semibold text-brand">Shared by these kennel mates</h4>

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

      <div className="space-y-2">
        <Label htmlFor={`${base}.foodNotes`}>Food Notes (optional)</Label>
        <Textarea
          id={`${base}.foodNotes`}
          className="min-h-16"
          {...register(`${base}.foodNotes` as const)}
        />
      </div>

      {detailFields.length > 0 && (
        <div className="space-y-2">
          <h4 className="pt-2 text-sm font-semibold text-brand">Each cat</h4>
          {isMidDay && <MidDaySnacksNote />}
          <div className="space-y-3">
            {detailFields.map((field, detailIndex) => {
              const cat = cats.find((c) => c.id === Number(field.catId));
              if (!cat) return null;
              return (
                <KennelMatesCatDetailFields
                  key={field.id}
                  form={form}
                  entryIndex={index}
                  detailIndex={detailIndex}
                  cat={cat}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
