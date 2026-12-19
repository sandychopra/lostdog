import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, MapPin, Plus, Trash2, UserPlus } from "lucide-react";
import { DEFAULT_TIME_ZONE, TIME_ZONES } from "shared/constants/timeZones.ts";
import { api } from "../lib/api";
import AppLayout from "./AppLayout";
import ErrorAlert from "./ErrorAlert";
import {
  formatEmailList,
  parseEmailList,
  RecipientsField,
  TimeZoneField,
} from "./LocationSettingsFields";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";

// The super admin's console: organizations, the locations each one runs, and
// who administers each organization (Admin at all its locations). Everything
// else (members, kennels, reminders) is managed inside each location.

interface AdminLocation {
  id: number;
  name: string;
  slug: string;
  timeZone: string;
  notificationEmails: string[];
  archivedAt: string | null;
  memberCount: number;
  catCount: number;
}

interface OrganizationAdmin {
  id: string;
  name: string;
  email: string;
  invitePending: boolean;
}

interface AdminOrganization {
  id: number;
  name: string;
  slug: string;
  partnerRescueName: string | null;
  logoKey: string | null;
  archivedAt: string | null;
  locations: AdminLocation[];
  admins: OrganizationAdmin[];
}

const QUERY_KEY = ["admin", "organizations"];

type DialogState =
  | { kind: "organization"; organization?: AdminOrganization }
  | { kind: "location"; organization: AdminOrganization; location?: AdminLocation }
  | { kind: "admin"; organization: AdminOrganization }
  | null;

const timeZoneLabel = (value: string) =>
  TIME_ZONES.find((zone) => zone.value === value)?.label ?? value;

/** Saves, then refreshes this page and the location menu (which lists locations too). */
function useAdminMutation<T>(fn: (input: T) => Promise<unknown>, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["me"] });
      onDone();
    },
  });
}

function OrganizationForm({
  organization,
  onDone,
}: {
  organization?: AdminOrganization;
  onDone: () => void;
}) {
  const [name, setName] = useState(organization?.name ?? "");
  const [partnerRescueName, setPartnerRescueName] = useState(organization?.partnerRescueName ?? "");
  const [archived, setArchived] = useState(organization?.archivedAt != null);
  const save = useAdminMutation(
    () =>
      organization
        ? api.put(`/api/admin/organizations/${organization.id}`, {
            name,
            partnerRescueName,
            archived,
          })
        : api.post("/api/admin/organizations", { name, partnerRescueName }),
    onDone,
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(undefined);
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save the organization" />}
      <div className="space-y-2">
        <Label htmlFor="orgName">Name</Label>
        <Input
          id="orgName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Happy Tails Rescue"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="partnerRescueName">Partner rescue</Label>
        <Input
          id="partnerRescueName"
          value={partnerRescueName}
          onChange={(e) => setPartnerRescueName(e.target.value)}
          placeholder="RCC"
          aria-describedby="partnerRescueHelp"
        />
        <p id="partnerRescueHelp" className="text-sm text-muted-foreground">
          Where cats go back to when they leave without being adopted, as in &ldquo;Return to
          RCC&rdquo;. Leave blank for &ldquo;the partner rescue&rdquo;.
        </p>
      </div>
      {organization && <LogoField organization={organization} />}
      {organization && (
        <div className="flex items-center gap-2">
          <Checkbox
            id="orgArchived"
            checked={archived}
            onCheckedChange={(c) => setArchived(c === true)}
          />
          <Label htmlFor="orgArchived" className="font-normal">
            Archived (nobody can open its locations)
          </Label>
        </div>
      )}
      <Button type="submit" disabled={save.isPending} className="w-full">
        {save.isPending ? "Saving..." : organization ? "Save" : "Add organization"}
      </Button>
    </form>
  );
}

/** Uploads, replaces or removes an organization's logo; saved straight away. */
function LogoField({ organization }: { organization: AdminOrganization }) {
  const queryClient = useQueryClient();
  const [hasLogo, setHasLogo] = useState(organization.logoKey !== null);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: ["me"] });
  };
  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("logo", file);
      return api.post(`/api/admin/organizations/${organization.id}/logo`, form);
    },
    onSuccess: () => {
      setHasLogo(true);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/admin/organizations/${organization.id}/logo`),
    onSuccess: () => {
      setHasLogo(false);
      refresh();
    },
  });
  return (
    <div className="space-y-2">
      <Label htmlFor="orgLogo">Logo</Label>
      {(upload.isError || remove.isError) && (
        <ErrorAlert error={upload.error ?? remove.error} fallback="Couldn't save the logo" />
      )}
      <div className="flex items-center gap-3">
        <Input
          id="orgLogo"
          type="file"
          accept="image/*"
          disabled={upload.isPending}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file);
            e.target.value = "";
          }}
        />
        {hasLogo && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Remove
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {upload.isPending
          ? "Uploading..."
          : hasLogo
            ? "Shown beside the organization's name. Choose a file to replace it."
            : "Optional. Shown beside the organization's name."}
      </p>
    </div>
  );
}

function LocationForm({
  organization,
  location,
  onDone,
}: {
  organization: AdminOrganization;
  location?: AdminLocation;
  onDone: () => void;
}) {
  const [name, setName] = useState(location?.name ?? "");
  const [timeZone, setTimeZone] = useState(location?.timeZone ?? DEFAULT_TIME_ZONE);
  const [recipients, setRecipients] = useState(formatEmailList(location?.notificationEmails ?? []));
  const [kennelCount, setKennelCount] = useState("8");
  const [archived, setArchived] = useState(location?.archivedAt != null);
  const save = useAdminMutation(() => {
    const settings = { name, timeZone, notificationEmails: parseEmailList(recipients) };
    return location
      ? api.put(`/api/admin/locations/${location.id}`, { ...settings, archived })
      : api.post(`/api/admin/organizations/${organization.id}/locations`, {
          ...settings,
          kennelCount: Number(kennelCount) || 0,
        });
  }, onDone);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(undefined);
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save the location" />}
      <div className="space-y-2">
        <Label htmlFor="locationName">Name</Label>
        <Input
          id="locationName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Fairfax"
        />
      </div>
      <TimeZoneField id="locationTimeZone" value={timeZone} onChange={setTimeZone} />
      <RecipientsField id="locationRecipients" value={recipients} onChange={setRecipients} />
      {location ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id="locationArchived"
            checked={archived}
            onCheckedChange={(c) => setArchived(c === true)}
          />
          <Label htmlFor="locationArchived" className="font-normal">
            Archived (nobody can open it; its records stay)
          </Label>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="kennelCount">Kennels to create</Label>
          <Input
            id="kennelCount"
            type="number"
            min={0}
            max={200}
            value={kennelCount}
            onChange={(e) => setKennelCount(e.target.value)}
            aria-describedby="kennelCountHelp"
          />
          <p id="kennelCountHelp" className="text-sm text-muted-foreground">
            Empty kennels numbered from 1. Its admins can add more later.
          </p>
        </div>
      )}
      <Button type="submit" disabled={save.isPending} className="w-full">
        {save.isPending ? "Saving..." : location ? "Save" : "Add location"}
      </Button>
    </form>
  );
}

function AdminForm({
  organization,
  onDone,
}: {
  organization: AdminOrganization;
  onDone: () => void;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const save = useAdminMutation(
    () =>
      api.post(`/api/admin/organizations/${organization.id}/admins`, {
        email,
        ...(name.trim() && { name }),
      }),
    onDone,
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(undefined);
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        They&apos;ll be an Admin at every {organization.name} location. Someone new gets an invite
        to set a password; someone who already uses Biscuits is told by email.
      </p>
      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't add the admin" />}
      <div className="space-y-2">
        <Label htmlFor="adminEmail">Email</Label>
        <Input
          id="adminEmail"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="adminName">Name (for someone new)</Label>
        <Input id="adminName" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <Button type="submit" disabled={save.isPending} className="w-full">
        {save.isPending ? "Adding..." : "Add admin"}
      </Button>
    </form>
  );
}

function OrganizationCard({
  organization,
  onEdit,
}: {
  organization: AdminOrganization;
  onEdit: (dialog: DialogState) => void;
}) {
  const [removing, setRemoving] = useState<OrganizationAdmin | null>(null);
  const remove = useAdminMutation(
    (admin: OrganizationAdmin) =>
      api.delete(`/api/admin/organizations/${organization.id}/admins/${admin.id}`),
    () => setRemoving(null),
  );
  const headingId = `org-${organization.id}`;

  return (
    <Card className="gap-4 p-4" aria-labelledby={headingId} role="region">
      <div className="flex flex-wrap items-center gap-2">
        <Building2 className="size-5 text-brand" aria-hidden />
        <h2 id={headingId} className="font-display text-xl font-semibold text-brand">
          {organization.name}
        </h2>
        {organization.archivedAt && <Badge variant="secondary">Archived</Badge>}
        {organization.partnerRescueName && (
          <span className="text-sm text-muted-foreground">
            Partner: {organization.partnerRescueName}
          </span>
        )}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={() => onEdit({ kind: "organization", organization })}
        >
          Edit
        </Button>
      </div>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Locations</h3>
          <Button size="sm" onClick={() => onEdit({ kind: "location", organization })}>
            <Plus className="size-4" />
            Add location
          </Button>
        </div>
        {organization.locations.length === 0 ? (
          <p className="text-sm text-muted-foreground">No locations yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {organization.locations.map((location) => (
              <li key={location.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
                <MapPin className="size-4 text-muted-foreground" aria-hidden />
                <span className="font-medium">{location.name}</span>
                {location.archivedAt && <Badge variant="secondary">Archived</Badge>}
                {location.notificationEmails.length === 0 && (
                  <Badge variant="warning">No email recipients</Badge>
                )}
                <span className="text-sm text-muted-foreground">
                  {location.memberCount} {location.memberCount === 1 ? "member" : "members"} ·{" "}
                  {location.catCount} {location.catCount === 1 ? "cat" : "cats"} ·{" "}
                  {timeZoneLabel(location.timeZone)} · id {location.id}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  aria-label={`Edit ${location.name}`}
                  onClick={() => onEdit({ kind: "location", organization, location })}
                >
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Organization admins</h3>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onEdit({ kind: "admin", organization })}
          >
            <UserPlus className="size-4" />
            Add admin
          </Button>
        </div>
        {organization.admins.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No admins yet. Add one so someone can run its locations.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {organization.admins.map((admin) => (
              <li key={admin.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
                <span className="font-medium">{admin.name}</span>
                <span className="text-sm text-muted-foreground">{admin.email}</span>
                {admin.invitePending && <Badge variant="outline">Invite pending</Badge>}
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  aria-label={`Remove ${admin.name} as admin`}
                  onClick={() => setRemoving(admin)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name} as admin?</AlertDialogTitle>
            <AlertDialogDescription>
              They&apos;ll no longer be an Admin across {organization.name}. Any location
              they&apos;re a member of keeps them, with their role there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && <ErrorAlert error={remove.error} fallback="Couldn't remove them" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => removing && remove.mutate(removing)}
            >
              Remove
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

export default function PlatformSetupPage() {
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = () => setDialog(null);
  const { data, isLoading, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () =>
      (await api.get<{ organizations: AdminOrganization[] }>("/api/admin/organizations")).data
        .organizations,
  });

  const title =
    dialog?.kind === "organization"
      ? dialog.organization
        ? `Edit ${dialog.organization.name}`
        : "Add organization"
      : dialog?.kind === "location"
        ? dialog.location
          ? `Edit ${dialog.location.name}`
          : `Add a location to ${dialog.organization.name}`
        : dialog?.kind === "admin"
          ? `Add an admin to ${dialog.organization.name}`
          : "";

  return (
    <AppLayout width="3xl">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Platform setup</h1>
        <Button onClick={() => setDialog({ kind: "organization" })}>
          <Plus className="size-4" />
          Add organization
        </Button>
      </div>
      <p className="mb-6 text-muted-foreground">
        Rescue organizations, the locations each one runs, and who administers them. Admins add
        their own volunteers, and any location-only Admins, from each location&apos;s Users page.
      </p>

      {error ? (
        <ErrorAlert message="Failed to load organizations" />
      ) : isLoading || !data ? (
        <div className="space-y-3">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : data.length === 0 ? (
        <p className="text-muted-foreground">No organizations yet.</p>
      ) : (
        <div className="space-y-4">
          {data.map((organization) => (
            <OrganizationCard
              key={organization.id}
              organization={organization}
              onEdit={setDialog}
            />
          ))}
        </div>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {dialog?.kind === "organization" && (
            <OrganizationForm organization={dialog.organization} onDone={close} />
          )}
          {dialog?.kind === "location" && (
            <LocationForm
              organization={dialog.organization}
              location={dialog.location}
              onDone={close}
            />
          )}
          {dialog?.kind === "admin" && (
            <AdminForm organization={dialog.organization} onDone={close} />
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
