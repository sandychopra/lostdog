import { MapPin } from "lucide-react";
import { useLocationContext } from "../lib/location";
import { useSignOut } from "../lib/useSignOut";
import AuthPageShell from "./AuthPageShell";
import { Button } from "./ui/button";

/**
 * Shown (by RequireAuth, in place of the page asked for) to someone who works
 * at several locations and hasn't picked one on this device yet. The choice is
 * remembered, and the banner's location menu changes it later.
 */
export default function ChooseLocationPage() {
  const { me, setActiveLocationId } = useLocationContext();
  const signOut = useSignOut();
  const organizations = (me?.organizations ?? []).filter((org) => org.locations.length > 0);

  return (
    <AuthPageShell title="Choose a location">
      <p className="text-sm text-muted-foreground">
        You can work at more than one location. Which one are you at today?
      </p>
      <div className="mt-6 space-y-5">
        {organizations.map((org) => (
          <section key={org.id} aria-labelledby={`org-${org.id}`} className="space-y-2">
            <h2
              id={`org-${org.id}`}
              className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
            >
              {org.name}
            </h2>
            {org.locations.map((location) => (
              <Button
                key={location.id}
                variant="outline"
                className="h-12 w-full justify-start gap-2 text-base"
                onClick={() => setActiveLocationId(location.id)}
              >
                <MapPin className="size-4" aria-hidden />
                {location.name}
              </Button>
            ))}
          </section>
        ))}
      </div>
      <Button variant="ghost" className="mt-6 w-full" onClick={signOut}>
        Sign out
      </Button>
    </AuthPageShell>
  );
}
