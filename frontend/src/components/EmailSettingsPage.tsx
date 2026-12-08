import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EmailSettingKey } from "shared/constants/emailSetting.ts";
import { api } from "../lib/api";
import AppLayout from "./AppLayout";
import ErrorAlert from "./ErrorAlert";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";

interface EmailSetting {
  key: EmailSettingKey;
  label: string;
  enabled: boolean;
}

interface EmailSettingGroup {
  title: string;
  settings: EmailSetting[];
}

const QUERY_KEY = ["email-settings"];

export default function EmailSettingsPage() {
  const queryClient = useQueryClient();
  const {
    data: groups,
    isLoading,
    error,
  } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const { data } = await api.get<{ groups: EmailSettingGroup[] }>("/api/email-settings");
      return data.groups;
    },
  });

  // Each tick saves on its own; the box flips straight away and flips back if
  // the save fails.
  const save = useMutation({
    mutationFn: ({ key, enabled }: { key: EmailSettingKey; enabled: boolean }) =>
      api.put(`/api/email-settings/${key}`, { enabled }),
    onMutate: async ({ key, enabled }) => {
      await queryClient.cancelQueries({ queryKey: QUERY_KEY });
      const previous = queryClient.getQueryData<EmailSettingGroup[]>(QUERY_KEY);
      queryClient.setQueryData<EmailSettingGroup[]>(QUERY_KEY, (old) =>
        old?.map((group) => ({
          ...group,
          settings: group.settings.map((s) => (s.key === key ? { ...s, enabled } : s)),
        })),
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
        Choose which automatic emails go to the shared notifications address. Anything posted while
        its email is off is never sent, even after you turn it back on. Invites and password resets
        always go out.
      </p>

      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save that setting" />}

      {error ? (
        <ErrorAlert message="Failed to load email settings" />
      ) : isLoading || !groups ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <Card key={group.title} className="gap-3 p-4">
              <h2 className="font-display text-lg font-semibold text-navy">{group.title}</h2>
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
