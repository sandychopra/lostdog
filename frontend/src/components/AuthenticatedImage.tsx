import { useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

interface AuthenticatedImageProps {
  photoId: number;
  /** Where the image's `/url` and `/file` endpoints live; defaults to the shift report photo. */
  apiPath?: string;
  /** "thumb" (default) for grid tiles; "full" for an enlarged view. */
  size?: "thumb" | "full";
  alt: string;
  className?: string;
  onClick?: () => void;
  /** Changes when the image at apiPath is replaced (e.g. a new logo), so the old one isn't reused. */
  version?: string;
}

// The backend signs URLs for 15 minutes; refresh well before that.
const SIGNED_URL_STALE_MS = 10 * 60 * 1000;

// Shows the thumbnail unless `size="full"`. With
// bucket storage the backend returns a short-lived signed URL the <img> loads
// directly from the bucket. With local disk (dev) it returns `url: null` and
// the image is fetched as a blob through the shared axios instance (rather
// than a plain <img src="...">) so viewing doesn't depend on the
// frontend/backend ending up same-site for cookies — see implementation plan.
export default function AuthenticatedImage({
  photoId,
  apiPath = `/api/photos/${photoId}`,
  size = "thumb",
  alt,
  className,
  onClick,
  version,
}: AuthenticatedImageProps) {
  const queryClient = useQueryClient();
  const resigned = useRef(false);

  const { data: signedUrl } = useQuery({
    queryKey: ["photoUrl", apiPath, size, version],
    queryFn: async () => {
      const { data } = await api.get<{ url: string | null }>(`${apiPath}/url`, {
        params: size === "thumb" ? { size: "thumb" } : undefined,
      });
      return data.url;
    },
    staleTime: SIGNED_URL_STALE_MS,
  });

  const { data: blob } = useQuery({
    queryKey: ["photoFile", apiPath, size, version],
    queryFn: async () => {
      const { data } = await api.get<Blob>(`${apiPath}/file`, {
        params: size === "thumb" ? { size: "thumb" } : undefined,
        responseType: "blob",
      });
      return data;
    },
    enabled: signedUrl === null,
  });

  const objectUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  const src = signedUrl ?? objectUrl;

  if (!src) {
    return <div className={className ?? "h-24 w-24 animate-pulse rounded-md bg-muted"} />;
  }

  // A signed URL that expired (e.g. a tab left open) fails to load; re-sign once.
  const handleError = () => {
    if (!signedUrl || resigned.current) return;
    resigned.current = true;
    void queryClient.invalidateQueries({ queryKey: ["photoUrl", apiPath, size, version] });
  };

  return (
    <img
      src={src}
      alt={alt}
      className={className ?? "h-24 w-24 rounded-md object-cover"}
      onClick={onClick}
      onError={handleError}
    />
  );
}
