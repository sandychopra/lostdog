import { TIME_ZONES } from "shared/constants/timeZones.ts";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Textarea } from "./ui/textarea";

/** "a@x.org, b@x.org\nc@x.org" → ["a@x.org", "b@x.org", "c@x.org"]; validated by the server. */
export function parseEmailList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((email) => email.trim())
    .filter(Boolean);
}

export function formatEmailList(emails: string[]): string {
  return emails.join("\n");
}

/** Who gets a location's notification and shift-report emails, one address per line. */
export function RecipientsField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Who gets this location&apos;s emails</Label>
      <Textarea
        id={id}
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={"team@example.org\nvolunteer-lead@example.org"}
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        One email address per line, such as a group address. Until there&apos;s at least one, this
        location&apos;s emails wait and nothing is sent.
      </p>
    </div>
  );
}

/** The time zone a location's emails show times in. */
export function TimeZoneField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Time zone</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {TIME_ZONES.map((zone) => (
          <NativeSelectOption key={zone.value} value={zone.value}>
            {zone.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
