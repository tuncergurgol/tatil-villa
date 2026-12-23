import { NextResponse } from "next/server";
import { toPublicMediaUrl } from "@/lib/public-media-url";
import { getRequestHostname } from "@/lib/public-site-profile";
import { canonicalOriginFromDomain } from "@/lib/search-discovery";

export const dynamic = "force-dynamic";

function fullyDecode(value: string) {
  let current = value.trim();
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

function isPrivateUpload(pathname: string) {
  return (
    pathname === "/uploads/villa-documents" ||
    pathname.startsWith("/uploads/villa-documents/")
  );
}

/** Eski `/_next/image?url=` isteklerini doğrudan dosya adresine çevirir. */
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("url") ?? "";
  const src = fullyDecode(raw);
  if (!src) {
    return new NextResponse("Not found", { status: 404 });
  }

  if (src.startsWith("/uploads/")) {
    if (isPrivateUpload(src.split("?")[0] ?? src)) {
      return new NextResponse("Not found", { status: 404 });
    }
    const origin = canonicalOriginFromDomain(
      (await getRequestHostname()) || "www.tatildeyiz.com.tr"
    );
    return NextResponse.redirect(new URL(toPublicMediaUrl(src), origin), 302);
  }

  try {
    const remote = new URL(src);
    if (
      remote.protocol === "https:" &&
      (remote.hostname === "r2.tatildeyiz.com.tr" ||
        remote.hostname === "images.unsplash.com")
    ) {
      if (
        remote.hostname === "r2.tatildeyiz.com.tr" &&
        isPrivateUpload(remote.pathname)
      ) {
        return new NextResponse("Not found", { status: 404 });
      }
      return NextResponse.redirect(remote, 302);
    }
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }

  return new NextResponse("Not found", { status: 404 });
}
