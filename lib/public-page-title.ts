import type { Metadata } from "next";
import type { PublicSiteProfile } from "@/lib/public-site-profile";

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

function titleAlreadyIncludesBrand(
  seoTitle: string,
  brand: string,
  domain: string
): boolean {
  const folded = seoTitle.toLocaleLowerCase("tr-TR");
  const brandFold = brand.toLocaleLowerCase("tr-TR");
  const domainFold = normalizeDomain(domain).toLocaleLowerCase("tr-TR");
  const apex = domainFold.replace(/^www\./, "");
  return (
    folded.includes(brandFold) ||
    folded.includes(domainFold) ||
    folded.includes(apex)
  );
}

/** Root layout `%s | marka` şablonunu çift markaya düşürmeden uygular. */
export function resolvePublicMetadataTitle(
  title: string,
  site: PublicSiteProfile
): Metadata["title"] {
  const trimmed = title.trim();
  if (!trimmed) return trimmed;
  const brand = site.brandName.trim() || normalizeDomain(site.domain);
  if (titleAlreadyIncludesBrand(trimmed, brand, site.domain)) {
    return { absolute: trimmed };
  }
  return trimmed;
}