import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export interface Reminder {
  id: number;
  text: string;
  active: boolean;
  sortOrder: number;
}

/** The active reminders, in order, for Home's rotating "Shift reminder" card. */
export function useReminders() {
  return useQuery({
    queryKey: ["reminders", "active"],
    queryFn: async () => {
      const { data } = await api.get<{ reminders: Reminder[] }>("/api/reminders");
      return data.reminders;
    },
  });
}
