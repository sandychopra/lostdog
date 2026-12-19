import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EmailSettingKey } from "shared/constants/emailSetting.ts";
import { api } from "../lib/api";
import AppLayout from "./AppLayout";
import ErrorAlert from "./ErrorAlert";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";
import { Button } from "./ui/button";
import {
  formatEmailList,
  parseEmailList,
  RecipientsField,
  TimeZoneField,
} from "./LocationSettingsFields";
import { useActiveLocation } from "../lib/location";

interface EmailSetting {
  key: EmailSettingKey;
  label: string;
  enabled: boolean;
}

interface EmailSettingGroup {
  title: string;
  settings: EmailSetting[];
}

interface Delivery {
  notificationEmails: string[];
  timeZone: string;
}

const QUERY_KEY = ["email-settings"];

/** Recipients and time zone for the active location, saved together. */
function DeliveryCard({ delivery }: { delivery: Delivery }) {
  const queryClient = useQueryClient();
  const [recipients, setRecipients] = useState(formatEmailList(delivery.notificationEmails));
  const [timeZone, setTimeZone] = useState(delivery.timeZone);
  const save = useMutation({
    mutationFn: async () =>
      (
        await api.put<{ delivery: Delivery }>("/api/email-settings/delivery", {
          notificationEmails: parseEmailList(recipients),
          timeZone,
        })
      ).data.delivery,
    onSuccess: (saved) => {
      setRecipients(formatEmailList(saved.notificationEmails));
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
  const changed =
    formatEmailList(parseEmailList(recipients)) !== formatEmailList(delivery.notificationEmails) ||
    timeZone !== delivery.timeZone;

  return (
    <Card className="gap-4 p-4">
      <h2 className="font-display text-lg font-semibold text-brand">Where emails go</h2>
      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save these settings" />}
      <RecipientsField id="recipients" value={recipients} onChange={setRecipients} />
      <TimeZoneField id="timeZone" value={timeZone} onChange={setTimeZone} />
      <div className="flex items-center gap-3">
        <Button onClick={() => save.mutate()} disabled={!changed || save.isPending}>
          {save.isPending ? "Saving..." : "Save"}
        </Button>
        {save.isSuccess && !changed && <span className="text-sm text-muted-foreground">Saved</span>}
      </div>
    </Card>
  );
}

export default function EmailSettingsPage() {
  const queryClient = useQueryClient();
  const location = useActiveLocation();
  const { data, isLoading, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () =>
      (await api.get<{ groups: EmailSettingGroup[]; delivery: Delivery }>("/api/email-settings"))
        .data,
  });
  const groups = data?.groups;

  // Each tick saves on its own; the box flips straight away and flips back if
  // the save fails.
  const save = useMutation({
    mutationFn: ({ key, enabled }: { key: EmailSettingKey; enabled: boolean }) =>
      api.put(`/api/email-settings/${key}`, { enabled }),
    onMutate: async ({ key, enabled }) => {
      await queryClient.cancelQueries({ queryKey: QUERY_KEY });
      const previous = queryClient.getQueryData<typeof data>(QUERY_KEY);
      queryClient.setQueryData<typeof data>(
        QUERY_KEY,
        (old) =>
          old && {
            ...old,
            groups: old.groups.map((group) => ({
              ...group,
              settings: group.settings.map((s) => (s.key === key ? { ...s, enabled } : s)),
            })),
          },
      );
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(QUERY_KEY, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEY }),
  });

  return (
    <AppLayout width="3xl">
      <h1 className="mb-2 text-3xl font-bold">Email settings</h1>
      <p className="mb-6 text-muted-foreground">
        Choose who gets {location?.name ?? "this location"}&apos;s automatic emails and which ones
        they get. Anything posted while its email is off is never sent, even after you turn it back
        on. Invites and password resets always go out.
      </p>

      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save that setting" />}

      {error ? (
        <ErrorAlert message="Failed to load email settings" />
      ) : isLoading || !data || !groups ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <DeliveryCard key={JSON.stringify(data.delivery)} delivery={data.delivery} />
          {groups.map((group) => (
            <Card key={group.title} className="gap-3 p-4">
              <h2 className="font-display text-lg font-semibold text-brand">{group.title}</h2>
              <ul className="space-y-3">
                {group.settings.map((setting) => {
                  const id = `email-${setting.key}`;
                  return (
                    <li key={setting.key} className="flex items-center gap-3">
                      <Checkbox
                        id={id}
                        checked={setting.enabled}
                        onCheckedChange={(checked) =>
                          save.mutate({ key: setting.key, enabled: checked === true })
                        }
                      />
                      <Label htmlFor={id} className="text-base font-normal">
                        {setting.label}
                      </Label>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </AppLayout>
  );
}
