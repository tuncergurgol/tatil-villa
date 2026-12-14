import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { locales } from "@/i18n/routing";
import { openGraphLocale } from "@/lib/i18n/hreflang";
import { siteConfig } from "@/lib/data";
import { getPublicSiteProfile } from "@/lib/public-site-profile";
import { getCompanySettings } from "@/lib/queries/company-settings";
import { getPublicSiteTracking } from "@/lib/queries/public-site-tracking";
import {
  normalizePublicPageTitle,
  resolvePublicTitleBrand,
} from "@/lib/public-page-title";
import { buildSearchEngineVerification } from "@/lib/search-discovery";

export function resolveMetadataBase(domain: string): URL {
  const cleaned = domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  return new URL(`https://${cleaned || "www.tatildeyiz.com.tr"}`);
}

export function absoluteAssetUrl(base: URL, assetPath: string): string {
  if (!assetPath) return "";
  if (/^https?:\/\//i.test(assetPath)) return assetPath;
  return new URL(assetPath.startsWith("/") ? assetPath : `/${assetPath}`, base)
    .toString();
}

export async function buildRootMetadata(): Promise<Metadata> {
  const [settings, locale] = await Promise.all([
    getCompanySettings(),
    getLocale(),
  ]);
  const site = await getPublicSiteProfile(settings);
  const tracking = await getPublicSiteTracking(site.key);
  const metadataBase = resolveMetadataBase(site.domain || siteConfig.name);
  const title = normalizePublicPageTitle(
    site.seoTitle?.trim() || `${siteConfig.name} - ${siteConfig.tagline}`,
    site
  );
  const description =
    site.seoDescription?.trim() ||
    "Türkiye'nin en güzel bölgelerinde villa ve bungalov kiralama.";
  const faviconUrl = site.faviconUrl?.trim() || "";
  const ogImageUrl =
    site.ogImageUrl?.trim() ||
    site.logoUrl?.trim() ||
    "";
  const ogImages = ogImageUrl
    ? [{ url: absoluteAssetUrl(metadataBase, ogImageUrl) }]
    : undefined;

  return {
    metadataBase,
    title: {
      default: title,
      template: `%s | ${resolvePublicTitleBrand(site) || siteConfig.name}`,
    },
    description,
    applicationName: site.brandName || siteConfig.name,
    referrer: "origin",
    icons: faviconUrl
      ? {
          icon: [{ url: faviconUrl }],
          shortcut: faviconUrl,
          apple: faviconUrl,
        }
      : undefined,
    openGraph: {
      type: "website",
      locale: openGraphLocale(locale),
      alternateLocale: locales
        .filter((item) => item !== locale)
        .map((item) => openGraphLocale(item)),
      siteName: site.brandName || siteConfig.name,
      title,
      description,
      images: ogImages,
    },
    twitter: {
      card: ogImages ? "summary_large_image" : "summary",
      title,
      description,
      images: ogImages?.map((image) => image.url),
    },
    verification: buildSearchEngineVerification(tracking),
    robots: {
      index: true,
      follow: true,
    },
  };
}
