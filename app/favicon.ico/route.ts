import { NextResponse } from "next/server";
import { toPublicMediaUrl } from "@/lib/public-media-url";
import { getPublicSiteProfile } from "@/lib/public-site-profile";
import { getCompanySettings } from "@/lib/queries/company-settings";
import { canonicalOriginFromDomain } from "@/lib/search-discovery";

export const dynamic = "force-dynamic";

/** Tarayıcıların istediği `/favicon.ico` için site faviconuna yönlendir. */
export async function GET() {
  const settings = await getCompanySettings();
  const site = await getPublicSiteProfile(settings);
  const favicon = site.faviconUrl?.trim() || "/icon.png";
  const target = toPublicMediaUrl(favicon);
  const origin = canonicalOriginFromDomain(site.domain || "www.tatildeyiz.com.tr");
  return NextResponse.redirect(new URL(target, origin), 302);
}
