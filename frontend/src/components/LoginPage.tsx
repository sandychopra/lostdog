import { useForm } from "react-hook-form";
import { PasswordInput } from "./PasswordInput";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { authClient } from "../lib/auth-client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import ErrorMessage from "./ErrorMessage";
import AuthPageShell from "./AuthPageShell";

const loginSchema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const navigate = useNavigate();
  // Set by ResetPasswordPage after a successful reset.
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const { data: session, isPending } = authClient.useSession();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) });

  if (isPending) {
    return null;
  }

  if (session) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    // A network failure (server down, flaky connection) throws instead of
    // returning `error`, so catch it or the button silently resets.
    let signInError;
    try {
      ({ error: signInError } = await authClient.signIn.email(values));
    } catch {
      setError("root", { message: "Can't reach the server — please try again." });
      return;
    }

    if (signInError) {
      setError("root", { message: signInError.message ?? "Unable to sign in." });
      return;
    }

    navigate("/", { replace: true });
  };

  return (
    <AuthPageShell title="Sign in">
      {notice && (
        <p role="status" className="mb-4 rounded-md bg-muted px-3 py-2 text-sm text-brand">
          {notice}
        </p>
      )}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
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
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="password">Password</Label>
            <Link
              to="/forgot-password"
              className="text-sm text-action underline-offset-4 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            aria-invalid={!!errors.password}
            {...register("password")}
          />
          <ErrorMessage message={errors.password?.message} />
        </div>
        <ErrorMessage message={errors.root?.message} />
        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      {/* There's no sign-up: say how a new volunteer gets in. */}
      <p className="mt-4 text-sm text-muted-foreground">
        New here? Ask an Admin at your location to add you. You&apos;ll get an email to set your
        password.
      </p>
    </AuthPageShell>
  );
}
