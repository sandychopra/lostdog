import AuthenticatedImage from "./AuthenticatedImage";

/** An organization's logo, when it has one (nothing otherwise). */
export default function OrganizationLogo({
  organization,
  className = "size-6",
}: {
  organization: { id: number; name: string; logoVersion: string | null };
  className?: string;
}) {
  if (!organization.logoVersion) return null;
  return (
    <AuthenticatedImage
      // A new logo has a new version, so the old one is never shown from cache.
      version={organization.logoVersion}
      photoId={organization.id}
      apiPath={`/api/organizations/${organization.id}/logo`}
      size="full"
      alt={`${organization.name} logo`}
      className={`${className} shrink-0 rounded-sm bg-white object-contain`}
    />
  );
}
