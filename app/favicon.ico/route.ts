import { NextResponse } from "next/server";
import { toPublicMediaUrl } from "@/lib/public-media-url";
import { getPublicSiteProfile } from "@/lib/public-site-profile";
import { getCompanySettings } from "@/lib/queries/company-settings";

export const dynamic = "force-dynamic";

/** Tarayıcıların istediği `/favicon.ico` için site faviconuna yönlendir. */
export async function GET(request: Request) {
  const settings = await getCompanySettings();
  const site = await getPublicSiteProfile(settings);
  const favicon = site.faviconUrl?.trim() || "/icon.png";
  const target = toPublicMediaUrl(favicon);
  return NextResponse.redirect(new URL(target, request.url), 302);
}
