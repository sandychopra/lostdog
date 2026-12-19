import type { ReactNode } from "react";
import EnvironmentBanner from "./EnvironmentBanner";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

/**
 * The signed-out page frame (pine banner with the logo, one card) shared by
 * sign-in, forgot/reset password, and the forced password change.
 */
export default function AuthPageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <div className="border-b-4 border-rose bg-brand pt-[env(safe-area-inset-top)] text-white">
        <EnvironmentBanner />
        <div className="mx-auto flex max-w-sm flex-col items-center gap-3 px-6 pt-10 pb-20 text-center">
          <img src="/logo-mark.png" alt="" className="size-28" />
          <p className="font-display text-3xl font-bold tracking-tight">Biscuits</p>
          <p className="font-display text-xl font-semibold tracking-tight">
            Every cat cared for, every day
          </p>
        </div>
      </div>
      <main className="relative mx-auto -mt-12 max-w-sm px-6 pb-16">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1 className="text-3xl font-bold">{title}</h1>
            </CardTitle>
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>
      </main>
    </div>
  );
}
