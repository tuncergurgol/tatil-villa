import {
  isLocaleIndexablePublicPath,
  localeFromPublicPath,
  publicIndexingRobots,
} from "@/lib/public-indexing";
import { localePrefixedPublicPath } from "@/lib/i18n/hreflang";

/** Sayfa metadata’sı layout noindex kararını ezmesin. */
export function publicPageRobots(
  locale: string,
  barePath: string,
  contentIndexable = true
) {
  const path = localePrefixedPublicPath(locale, barePath);
  const localeOk = isLocaleIndexablePublicPath(
    localeFromPublicPath(path),
    path
  );
  return publicIndexingRobots(contentIndexable && localeOk);
}