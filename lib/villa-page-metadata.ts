import type { Metadata } from "next";
import type { PublicSiteProfile } from "@/lib/public-site-profile";
import { usesTesisListingCopy } from "@/lib/public-listing-copy";
import {
  absoluteAssetUrl,
  resolveMetadataBase,
} from "@/lib/site-metadata";
import { buildPublicAlternates, openGraphLocale } from "@/lib/i18n/hreflang";
import { locales } from "@/i18n/routing";
import {
  isIndexableLocale,
  publicIndexingRobots,
} from "@/lib/public-indexing";
import { getVillaShowcaseImage } from "@/lib/villa-gallery";

export type VillaMetadataSource = {
  slug: string;
  name: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  description?: string | null;
  image?: string | null;
  images?: string[];
};

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

function titleAlreadyIncludesBrand(seoTitle: string, brand: string, domain: string) {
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

function resolveVillaPageTitle(
  villa: VillaMetadataSource,
  site: PublicSiteProfile
): string {
  const brand = site.brandName.trim() || normalizeDomain(site.domain);
  const seoTitle = villa.seoTitle?.trim();
  if (seoTitle) {
    if (titleAlreadyIncludesBrand(seoTitle, brand, site.domain)) {
      return seoTitle;
    }
    return `${seoTitle} | ${brand}`;
  }
  return `${villa.name} | ${brand}`;
}

function resolveVillaPageDescription(
  villa: VillaMetadataSource,
  siteKey?: string
): string {
  const seo = villa.seoDescription?.trim();
  if (seo) return seo;
  const fromBody = stripHtml(villa.description ?? "");
  if (fromBody) return fromBody.slice(0, 320);
  const noun = usesTesisListingCopy(siteKey) ? "tesis" : "villa";
  return `${villa.name} kiralık ${noun} ve tatil seçenekleri.`;
}

export function buildVillaDetailMetadata(
  villa: VillaMetadataSource,
  site: PublicSiteProfile,
  options?: { locale?: string }
): Metadata {
  const metadataBase = resolveMetadataBase(site.domain);
  const domain = metadataBase.host;
  const title = resolveVillaPageTitle(villa, site);
  const description = resolveVillaPageDescription(villa, site.key);
  const showcase = getVillaShowcaseImage({
    image: villa.image ?? "",
    images: villa.images ?? [],
  });
  const imageUrl = showcase ? absoluteAssetUrl(metadataBase, showcase) : "";
  const locale = options?.locale || "tr";
  const alternates = buildPublicAlternates(locale, `/${villa.slug}`);
  const pageUrl = new URL(alternates.canonical, metadataBase).toString();
  const ogImages = imageUrl ? [{ url: imageUrl, alt: villa.name }] : undefined;

  return {
    title: { absolute: title },
    description,
    robots: publicIndexingRobots(isIndexableLocale(locale)),
    alternates,
    openGraph: {
      type: "website",
      locale: openGraphLocale(locale),
      alternateLocale: locales
        .filter((item) => item !== locale)
        .map((item) => openGraphLocale(item)),
      siteName: site.brandName || domain,
      title,
      description,
      url: pageUrl,
      images: ogImages,
    },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title,
      description,
      images: imageUrl ? [imageUrl] : undefined,
    },
  };
}
