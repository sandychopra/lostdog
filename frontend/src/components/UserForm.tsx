import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createUserSchema,
  updateUserSchema,
  type CreateUserInput,
  type UpdateUserInput,
} from "shared/schemas/users.ts";
import { LocationRole } from "shared/constants/locationRole.ts";
import { USER_CATEGORIES, type UserCategory } from "shared/constants/userCategory.ts";
import { api } from "../lib/api";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";

interface UserData {
  id: string;
  name: string;
  email: string;
  role: LocationRole;
  categories: UserCategory[];
}

interface UserFormProps {
  user?: UserData;
  /** `notice` is a message for the Users page, e.g. whether the invite went out. */
  onSuccess: (notice?: string) => void;
}

export default function UserForm({ user, onSuccess }: UserFormProps) {
  const isEdit = !!user;
  const queryClient = useQueryClient();

  // Create and update share one shape; let RHF infer the raw and parsed types.
  const form = useForm({
    resolver: zodResolver(isEdit ? updateUserSchema : createUserSchema),
    defaultValues: {
      name: user?.name ?? "",
      email: user?.email ?? "",
      role: user?.role ?? LocationRole.Volunteer,
      categories: user?.categories ?? [],
    },
  });

  const mutation = useMutation({
    mutationFn: async (payload: CreateUserInput | UpdateUserInput) => {
      if (isEdit) {
        await api.put(`/api/users/${user.id}`, payload);
        return undefined;
      }
      const { data } = await api.post<{
        emailSent: boolean;
        existingAccount: boolean;
        user: { name: string; invitePending: boolean };
      }>("/api/users", payload);
      // Someone who already uses Biscuits at another location keeps their
      // account (and the name on it); they're just told about this location.
      if (data.existingAccount && !data.user.invitePending) {
        return data.emailSent
          ? `${data.user.name} already had an account, so they were added here and emailed to let them know.`
          : `${data.user.name} already had an account and was added here, but the email letting them know couldn't be sent.`;
      }
      return data.emailSent
        ? `Invite sent to ${payload.email}.`
        : `${data.user.name} was added, but the invite email couldn't be sent. Use "Resend invite" to try again.`;
    },
    onSuccess: (notice) => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      form.reset();
      mutation.reset();
      onSuccess(notice);
    },
  });

  return (
    <form
      onSubmit={form.handleSubmit((data) => mutation.mutate(data))}
      className="flex h-full min-h-0 flex-col"
      autoComplete="off"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <div className="space-y-2">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            placeholder="Full name"
            aria-invalid={!!form.formState.errors.name}
            {...form.register("name")}
          />
          <ErrorMessage message={form.formState.errors.name?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            placeholder="user@example.com"
            autoComplete="off"
            aria-invalid={!!form.formState.errors.email}
            {...form.register("email")}
          />
          <ErrorMessage message={form.formState.errors.email?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="role">Role</Label>
          <NativeSelect id="role" {...form.register("role")}>
            <NativeSelectOption value={LocationRole.Volunteer}>Volunteer</NativeSelectOption>
            <NativeSelectOption value={LocationRole.Admin}>Admin</NativeSelectOption>
          </NativeSelect>
          <ErrorMessage message={form.formState.errors.role?.message} />
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Categories (optional)</legend>
          <Controller
            control={form.control}
            name="categories"
            render={({ field }) => {
              const selected = field.value ?? [];
              return (
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {USER_CATEGORIES.map((category) => (
                    <div key={category} className="flex items-center gap-2">
                      <Checkbox
                        id={`category-${category}`}
                        checked={selected.includes(category)}
                        onCheckedChange={(checked) =>
                          field.onChange(
                            checked === true
                              ? [...selected, category]
                              : selected.filter((c) => c !== category),
                          )
                        }
                      />
                      <Label htmlFor={`category-${category}`} className="font-normal">
                        {category}
                      </Label>
                    </div>
                  ))}
                </div>
              );
            }}
          />
        </fieldset>
        {!isEdit && (
          <p className="text-sm text-muted-foreground">
            We&apos;ll email them a link to choose their own password. The link is valid for 7 days.
          </p>
        )}
      </div>
      <div className="shrink-0 space-y-4 pt-4">
        {mutation.error && (
          <ErrorAlert
            error={mutation.error}
            fallback={`Failed to ${isEdit ? "update" : "create"} user`}
          />
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {isEdit
              ? mutation.isPending
                ? "Saving..."
                : "Save Changes"
              : mutation.isPending
                ? "Adding..."
                : "Add User"}
          </Button>
        </div>
      </div>
    </form>
  );
}
