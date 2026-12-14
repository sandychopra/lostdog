import { useForm } from "react-hook-form";
import { PasswordInput } from "./PasswordInput";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router";
import { resetPasswordSchema, type ResetPasswordInput } from "shared/schemas/users.ts";
import { authClient } from "../lib/auth-client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import ErrorMessage from "./ErrorMessage";
import AuthPageShell from "./AuthPageShell";

/**
 * Where every emailed password link lands: "Forgot password", and the invite
 * and reset links admins send (backend/src/lib/passwordLinks.ts). The link lands here: Better Auth checks the token and redirects
 * here with `?token=…`, or with `?error=INVALID_TOKEN` if it's expired or used.
 */
export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token");
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({ resolver: zodResolver(resetPasswordSchema) });

  if (!token || params.get("error")) {
    return (
      <AuthPageShell title="Link expired">
        <div className="space-y-4">
          <p>This link is invalid or has expired. Each link works only once.</p>
          <Link
            to="/forgot-password"
            className="text-sm text-blue underline-offset-4 hover:underline"
          >
            Send a new link
          </Link>
        </div>
      </AuthPageShell>
    );
  }

  const onSubmit = async ({ newPassword }: ResetPasswordInput) => {
    let resetError;
    try {
      ({ error: resetError } = await authClient.resetPassword({ newPassword, token }));
    } catch {
      setError("root", { message: "Can't reach the server — please try again." });
      return;
    }
    if (resetError) {
      setError("root", {
        message:
          resetError.code === "INVALID_TOKEN"
            ? "This link is invalid or has expired. Please request a new one."
            : (resetError.message ?? "Unable to set your password."),
      });
      return;
    }
    navigate("/login", {
      replace: true,
      state: { notice: "Your password has been set. Sign in with your new password." },
    });
  };

  return (
    <AuthPageShell title="Choose your password">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="newPassword">New password</Label>
          <PasswordInput
            id="newPassword"
            autoComplete="new-password"
            placeholder="Minimum 8 characters"
            aria-invalid={!!errors.newPassword}
            {...register("newPassword")}
          />
          <ErrorMessage message={errors.newPassword?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...register("confirmPassword")}
          />
          <ErrorMessage message={errors.confirmPassword?.message} />
        </div>
        <ErrorMessage message={errors.root?.message} />
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Saving..." : "Set new password"}
        </Button>
      </form>
    </AuthPageShell>
  );
}
