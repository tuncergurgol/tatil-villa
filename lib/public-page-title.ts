import type { Metadata } from "next";
import {
  PUBLIC_SITE_META,
  type BuiltInPublicSiteKey,
} from "@/lib/public-site-keys";
import type { PublicSiteProfile } from "@/lib/public-site-profile";

type TitleSite = Pick<PublicSiteProfile, "key" | "brandName" | "domain">;

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

function fold(value: string): string {
  return value.toLocaleLowerCase("tr-TR");
}

function splitTitle(title: string): string[] {
  return title
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
}

type KnownBrand = {
  key: string;
  label: string;
  apex: string;
};

function knownBrands(): KnownBrand[] {
  return (
    Object.entries(PUBLIC_SITE_META) as [
      BuiltInPublicSiteKey,
      { domain: string; label: string },
    ][]
  ).map(([key, meta]) => ({
    key,
    label: meta.label,
    apex: normalizeDomain(meta.domain).replace(/^www\./, ""),
  }));
}

/** CMS’te marka alanına domain yazıldıysa başlıkta site etiketini kullan. */
export function resolvePublicTitleBrand(site: TitleSite): string {
  const brand = site.brandName.trim();
  const domain = normalizeDomain(site.domain);
  const apex = domain.replace(/^www\./, "");
  const folded = fold(brand);
  const brandIsHost =
    !brand ||
    folded === fold(domain) ||
    folded === fold(apex) ||
    folded === fold(`www.${apex}`);
  if (brandIsHost) {
    const label =
      PUBLIC_SITE_META[site.key as BuiltInPublicSiteKey]?.label?.trim() ?? "";
    if (label) return label;
  }
  return brand || apex;
}

function replaceFoldedToken(title: string, token: string, replacement: string): string {
  const foldedTitle = fold(title);
  const foldedToken = fold(token);
  if (!foldedToken || !foldedTitle.includes(foldedToken)) return title;
  let result = "";
  let cursor = 0;
  let searchFrom = 0;
  while (searchFrom < foldedTitle.length) {
    const at = foldedTitle.indexOf(foldedToken, searchFrom);
    if (at < 0) break;
    result += title.slice(cursor, at) + replacement;
    cursor = at + foldedToken.length;
    searchFrom = at + foldedToken.length;
  }
  return result + title.slice(cursor);
}

function replaceHostTokens(title: string, apex: string, replacement: string): string {
  const tokens = [`www.${apex}`, apex].sort((a, b) => b.length - a.length);
  let next = title;
  for (const token of tokens) {
    next = replaceFoldedToken(next, token, replacement);
  }
  return next;
}

function retargetForeignBrands(title: string, site: TitleSite, displayBrand: string): string {
  let next = title;
  for (const brand of knownBrands()) {
    if (brand.key === site.key) continue;
    next = replaceHostTokens(next, brand.apex, displayBrand);
    next = replaceFoldedToken(next, brand.label, displayBrand);
  }
  return next;
}

function includesDisplayBrand(title: string, displayBrand: string): boolean {
  const brand = fold(displayBrand);
  return brand.length > 3 && fold(title).includes(brand);
}

function collapseRepeatedBrand(title: string, displayBrand: string): string {
  const parts = splitTitle(title);
  if (parts.length < 2) return title.trim();
  let seen = false;
  const kept: string[] = [];
  for (const part of parts) {
    if (!includesDisplayBrand(part, displayBrand)) {
      kept.push(part);
      continue;
    }
    if (!seen) {
      kept.push(part);
      seen = true;
      continue;
    }
    const remainder = replaceFoldedToken(part, displayBrand, "")
      .replace(/^[\s|–—-]+|[\s|–—-]+$/g, "")
      .trim();
    if (remainder) kept.push(remainder);
  }
  return kept.join(" | ");
}

/** Başlıktaki yabancı markayı ve domain sonekini yayınlayan hostun markasına indirger. */
export function normalizePublicPageTitle(title: string, site: TitleSite): string {
  const displayBrand = resolvePublicTitleBrand(site);
  const ownApex = normalizeDomain(site.domain).replace(/^www\./, "");
  let next = retargetForeignBrands(title.trim(), site, displayBrand);
  if (ownApex) next = replaceHostTokens(next, ownApex, displayBrand);
  next = collapseRepeatedBrand(next, displayBrand);
  return next.replace(/\s+\|\s+$/g, "").trim();
}

/** `Marka sloganı | domain` gibi CMS başlıklarında gereksiz domain sonekini kaldırır. */
export function stripRedundantDomainTitleSuffix(title: string, site: TitleSite): string {
  return normalizePublicPageTitle(title, site);
}

/** Root layout `%s | marka` şablonunu çift markaya düşürmeden uygular. */
export function resolvePublicMetadataTitle(
  title: string,
  site: TitleSite
): Metadata["title"] {
  const trimmed = normalizePublicPageTitle(title, site);
  if (!trimmed) return trimmed;
  const brand = resolvePublicTitleBrand(site);
  if (includesDisplayBrand(trimmed, brand)) {
    return { absolute: trimmed };
  }
  return trimmed;
}

/** Villa gibi şablonu baypas eden sayfalarda markayı bir kez ekler. */
export function ensurePublicTitleBrand(title: string, site: TitleSite): string {
  const normalized = normalizePublicPageTitle(title, site);
  const brand = resolvePublicTitleBrand(site);
  if (!normalized) return brand;
  if (includesDisplayBrand(normalized, brand)) return normalized;
  return `${normalized} | ${brand}`;
}
