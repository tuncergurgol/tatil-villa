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

/** `Marka sloganı | domain` gibi CMS başlıklarında gereksiz domain sonekini kaldırır. */
export function stripRedundantDomainTitleSuffix(
  title: string,
  site: PublicSiteProfile
): string {
  const parts = title
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return title.trim();
  const domain = normalizeDomain(site.domain).toLocaleLowerCase("tr-TR");
  const apex = domain.replace(/^www\./, "");
  const last = parts[parts.length - 1].toLocaleLowerCase("tr-TR");
  if (last !== domain && last !== apex) return title.trim();
  const head = parts.slice(0, -1).join(" | ");
  const brand = site.brandName.trim() || normalizeDomain(site.domain);
  if (titleAlreadyIncludesBrand(head, brand, site.domain)) {
    return head;
  }
  return title.trim();
}

/** Root layout `%s | marka` şablonunu çift markaya düşürmeden uygular. */
export function resolvePublicMetadataTitle(
  title: string,
  site: PublicSiteProfile
): Metadata["title"] {
  const trimmed = stripRedundantDomainTitleSuffix(title, site);
  if (!trimmed) return trimmed;
  const brand = site.brandName.trim() || normalizeDomain(site.domain);
  if (titleAlreadyIncludesBrand(trimmed, brand, site.domain)) {
    return { absolute: trimmed };
  }
  return trimmed;
}