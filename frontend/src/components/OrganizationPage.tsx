import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { MapPin } from "lucide-react";
import { TIME_ZONES } from "shared/constants/timeZones.ts";
import { api } from "../lib/api";
import { useActiveLocation, useLocationContext } from "../lib/location";
import AppLayout from "./AppLayout";
import OrganizationLogo from "./OrganizationLogo";
import ErrorAlert from "./ErrorAlert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

interface OverviewLocation {
  id: number;
  name: string;
  timeZone: string;
  notificationEmails: string[];
  memberCount: number;
  catCount: number;
  openTaskCount: number;
  lastReportDate: string | null;
}

interface Overview {
  id: number;
  name: string;
  admins: { id: string; name: string; email: string }[];
  locations: OverviewLocation[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The active location's organization at a glance, for its admins: each
 * location's cats, open tasks, people and last report, with a way in.
 * Organizations and locations are set up by the super admin.
 */
export default function OrganizationPage() {
  const active = useActiveLocation();
  const { setActiveLocationId } = useLocationContext();
  const navigate = useNavigate();
  const organizationId = active?.organization.id;
  const { data, isLoading, error } = useQuery({
    queryKey: ["organization", organizationId],
    queryFn: async () =>
      (await api.get<{ organization: Overview }>(`/api/organizations/${organizationId}`)).data
        .organization,
    enabled: organizationId !== undefined,
  });

  return (
    <AppLayout width="3xl">
      <h1 className="mb-2 flex items-center gap-3 text-3xl font-bold">
        {active && <OrganizationLogo organization={active.organization} className="size-10" />}
        {data?.name ?? active?.organization.name}
      </h1>
      <p className="mb-6 text-muted-foreground">
        As an admin of the whole organization you can open any of its locations, and you&apos;re an
        Admin in each.
      </p>

      {error ? (
        <ErrorAlert message="Failed to load the organization" />
      ) : isLoading || !data ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : (
        <div className="space-y-4">
          <ul className="space-y-3">
            {data.locations.map((location) => {
              const current = location.id === active?.id;
              return (
                <li key={location.id}>
                  <Card className="flex-row flex-wrap items-center gap-3 p-4">
                    <MapPin className="size-5 text-brand" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-lg font-semibold text-brand">
                        {location.name}
                        {current && (
                          <Badge variant="secondary" className="ml-2 align-middle">
                            You&apos;re here
                          </Badge>
                        )}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {plural(location.catCount, "cat", "cats")} ·{" "}
                        {plural(location.openTaskCount, "open task", "open tasks")} ·{" "}
                        {plural(location.memberCount, "person", "people")} · last report{" "}
                        {location.lastReportDate
                          ? new Date(location.lastReportDate).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              timeZone: "UTC",
                            })
                          : "none yet"}{" "}
                        ·{" "}
                        {TIME_ZONES.find((zone) => zone.value === location.timeZone)?.label ??
                          location.timeZone}{" "}
                        time
                      </p>
                      {location.notificationEmails.length === 0 && (
                        <p className="mt-1 text-sm text-destructive">
                          Nobody gets this location&apos;s emails yet; set them under Email settings
                          there.
                        </p>
                      )}
                    </div>
                    {!current && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setActiveLocationId(location.id);
                          navigate("/");
                        }}
                      >
                        Open
                      </Button>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>

          <Card className="gap-2 p-4">
            <h2 className="font-display text-lg font-semibold text-brand">Organization admins</h2>
            <ul className="text-sm">
              {data.admins.map((admin) => (
                <li key={admin.id}>
                  {admin.name} <span className="text-muted-foreground">· {admin.email}</span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              To add or remove organization admins, or to open a new location, contact the
              app&apos;s support team.
            </p>
          </Card>
        </div>
      )}
    </AppLayout>
  );
}
