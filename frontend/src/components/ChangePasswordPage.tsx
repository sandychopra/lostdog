import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router";
import { changePasswordSchema, type ChangePasswordInput } from "shared/schemas/users.ts";
import { authClient } from "../lib/auth-client";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import ErrorMessage from "./ErrorMessage";
import AppLayout from "./AppLayout";
import AuthPageShell from "./AuthPageShell";
import { useSignOut } from "../lib/useSignOut";

function ChangePasswordForm({ onChanged }: { onChanged: () => Promise<void> }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema) });

  const onSubmit = async ({ currentPassword, newPassword }: ChangePasswordInput) => {
    let changeError;
    try {
      ({ error: changeError } = await authClient.changePassword({
        currentPassword,
        newPassword,
        // Anyone who had this password (or a stolen cookie) is signed out elsewhere.
        revokeOtherSessions: true,
      }));
    } catch {
      setError("root", { message: "Can't reach the server — please try again." });
      return;
    }
    if (changeError) {
      if (changeError.code === "INVALID_PASSWORD") {
        setError("currentPassword", { message: "Current password is incorrect" });
      } else {
        setError("root", { message: changeError.message ?? "Unable to change your password." });
      }
      return;
    }
    await onChanged();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="currentPassword">Current password</Label>
        <Input
          id="currentPassword"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.currentPassword}
          {...register("currentPassword")}
        />
        <ErrorMessage message={errors.currentPassword?.message} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="newPassword">New password</Label>
        <Input
          id="newPassword"
          type="password"
          autoComplete="new-password"
          placeholder="Minimum 8 characters"
          aria-invalid={!!errors.newPassword}
          {...register("newPassword")}
        />
        <ErrorMessage message={errors.newPassword?.message} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirm new password</Label>
        <Input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!errors.confirmPassword}
          {...register("confirmPassword")}
        />
        <ErrorMessage message={errors.confirmPassword?.message} />
      </div>
      <ErrorMessage message={errors.root?.message} />
      <Button type="submit" disabled={isSubmitting} className="w-full">
        {isSubmitting ? "Saving..." : "Change password"}
      </Button>
    </form>
  );
}

/**
 * Self-service password change. When an admin has just set a temporary password
 * (`mustChangePassword`), RequireAuth sends every route here and the page drops
 * the app navigation until a new password is chosen.
 */
export default function ChangePasswordPage() {
  const { data: session, refetch } = authClient.useSession();
  const signOut = useSignOut();
  const [changed, setChanged] = useState(false);
  const forced = session?.user.mustChangePassword === true;

  // Refetching clears mustChangePassword, so RequireAuth stops redirecting here.
  const onChanged = async () => {
    setChanged(true);
    await refetch();
  };

  if (forced) {
    return (
      <AuthPageShell title="Choose your password">
        <div className="space-y-4">
          <p className="rounded-md bg-gold-wash px-3 py-2 text-sm text-ink">
            An admin set a temporary password for your account. Please choose your own before
            continuing.
          </p>
          <ChangePasswordForm onChanged={onChanged} />
          <button
            type="button"
            onClick={() => void signOut()}
            className="cursor-pointer text-sm text-blue underline-offset-4 hover:underline"
          >
            Sign out
          </button>
        </div>
      </AuthPageShell>
    );
  }

  return (
    <AppLayout width="sm">
      <h1 className="mb-4 text-3xl font-bold">Change password</h1>
      <Card>
        <CardContent className="space-y-4">
          {changed ? (
            <>
              <p role="status">
                Your password has been changed. Any other devices you were signed in on have been
                signed out.
              </p>
              <Link to="/" className="text-sm text-blue underline-offset-4 hover:underline">
                Back to the app
              </Link>
            </>
          ) : (
            <ChangePasswordForm onChanged={onChanged} />
          )}
        </CardContent>
      </Card>
    </AppLayout>
  );
}
