import type { PublicSiteKey } from "@/lib/public-site-keys";
import { seoGuideSlugsForSite } from "@/lib/seo-matrix";
import { getRegionBySlug } from "@/lib/queries/regions";
import { EXTRA_REGION_GUIDE_FACTS } from "@/lib/seo-region-guide-factory";

export type GuideRegionView = {
  id: string;
  slug: string;
  name: string;
  displayName: string;
  level: string;
  image: string;
  description: string;
  longDescription: string;
  seoTitle: string;
  seoDescription: string;
  villaCount: number;
};

const factsBySlug = new Map(
  EXTRA_REGION_GUIDE_FACTS.map((facts) => [facts.slug, facts])
);

export function guideRegionStub(slug: string): GuideRegionView | null {
  const facts = factsBySlug.get(slug.trim().toLowerCase());
  if (!facts) return null;
  return {
    id: `seo-guide-${facts.slug}`,
    slug: facts.slug,
    name: facts.name,
    displayName: facts.name,
    level: "guide-hub",
    image: "",
    description: facts.areaLine,
    longDescription: "",
    seoTitle: "",
    seoDescription: "",
    villaCount: 0,
  };
}

export function guideRegionDisplayName(slug: string): string {
  return factsBySlug.get(slug.trim().toLowerCase())?.name ?? slug;
}

export async function resolveGuideRegion(slug: string, siteKey: PublicSiteKey) {
  const fromDb = await getRegionBySlug(slug, siteKey);
  if (fromDb) return fromDb;
  const normalized = slug.trim().toLowerCase();
  const allowed = seoGuideSlugsForSite(siteKey) as readonly string[];
  if (!allowed.includes(normalized)) return null;
  return guideRegionStub(normalized);
}