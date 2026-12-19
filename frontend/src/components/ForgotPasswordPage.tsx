import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "react-router";
import { authClient } from "../lib/auth-client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import ErrorMessage from "./ErrorMessage";
import AuthPageShell from "./AuthPageShell";

const forgotPasswordSchema = z.object({ email: z.email("Enter a valid email") });

type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

const backToSignIn = (
  <Link to="/login" className="text-sm text-action underline-offset-4 hover:underline">
    Back to sign in
  </Link>
);

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({ resolver: zodResolver(forgotPasswordSchema) });

  const onSubmit = async ({ email }: ForgotPasswordValues) => {
    let requestError;
    try {
      ({ error: requestError } = await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/reset-password`,
      }));
    } catch {
      setError("root", { message: "Can't reach the server — please try again." });
      return;
    }
    if (requestError) {
      setError("root", {
        message:
          requestError.status === 429
            ? "Too many reset requests. Please wait a while and try again."
            : (requestError.message ?? "Unable to send a reset link."),
      });
      return;
    }
    setSent(true);
  };

  if (sent) {
    return (
      <AuthPageShell title="Check your email">
        <div className="space-y-4">
          <p role="status">
            If that email has an account, we&apos;ve sent it a link to reset your password. The link
            expires in 1 hour.
          </p>
          <p className="text-sm text-muted-foreground">
            Nothing arrived? Check your spam folder, or ask an admin to reset it for you.
          </p>
          {backToSignIn}
        </div>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell title="Forgot password">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Enter your email and we&apos;ll send you a link to choose a new password.
        </p>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            aria-invalid={!!errors.email}
            {...register("email")}
          />
          <ErrorMessage message={errors.email?.message} />
        </div>
        <ErrorMessage message={errors.root?.message} />
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Sending..." : "Send reset link"}
        </Button>
        {backToSignIn}
      </form>
    </AuthPageShell>
  );
}
