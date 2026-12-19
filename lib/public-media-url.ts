const MEDIA_BASE = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "").replace(/\/+$/, "");

function encodePathSegments(pathname: string) {
  return pathname
    .split("/")
    .map((segment, index) => {
      if (index === 0 || !segment) return segment;
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join("/");
}

/** `/uploads/...` yollarını R2 genel adresine çevirir. villa-documents public değildir. */
export function toPublicMediaUrl(src: string): string {
  const value = src.trim();
  if (!value) return value;
  if (
    value.startsWith("data:") ||
    value.startsWith("blob:") ||
    value.startsWith("/api/") ||
    value.startsWith("/_next/")
  ) {
    return value;
  }

  if (value.startsWith("http://") || value.startsWith("https://")) {
    try {
      const url = new URL(value);
      url.pathname = encodePathSegments(url.pathname);
      return url.toString();
    } catch {
      return value;
    }
  }

  if (!MEDIA_BASE) return value;
  if (!value.startsWith("/uploads/")) return value;
  if (value.startsWith("/uploads/villa-documents/")) return value;

  const queryIndex = value.indexOf("?");
  const pathname = queryIndex === -1 ? value : value.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : value.slice(queryIndex);
  return `${MEDIA_BASE}${encodePathSegments(pathname)}${query}`;
}

export function isPublicMediaCdnEnabled() {
  return MEDIA_BASE.length > 0;
}
