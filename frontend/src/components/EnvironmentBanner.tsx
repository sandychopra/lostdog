import { FlaskConical } from "lucide-react";

// Set PUBLIC_ENVIRONMENT_LABEL (e.g. "TEST") on a non-production copy such as
// staging so nobody mistakes it for the real app. Vite inlines it at build
// time; the backend reads the same variable to tell search engines to stay out
// (blockSearchEngines in backend/src/lib/frontendHosting.ts). Blank in
// production, where this renders nothing.
const configuredLabel = import.meta.env.PUBLIC_ENVIRONMENT_LABEL?.trim() ?? "";

/**
 * A gold strip at the top of the pine page header. It sits inside the header
 * (below its safe-area padding) so it never lands under a phone's notch.
 */
export default function EnvironmentBanner({ label = configuredLabel }: { label?: string }) {
  if (!label) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-gold px-4 py-1 text-center text-sm font-semibold text-brand"
    >
      <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
      <span>{label} site: not the real app. Data here is for testing and may be wiped.</span>
    </div>
  );
}
