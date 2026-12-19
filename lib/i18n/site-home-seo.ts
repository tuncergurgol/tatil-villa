import type { AppLocale } from "@/i18n/routing";
import type { PublicSiteProfile } from "@/lib/public-site-profile";
import type { BuiltInPublicSiteKey } from "@/lib/public-site-keys";
import { homeSeo } from "@/lib/i18n/international-seo";

type SeoCopy = { title: string; description: string };

const FOREIGN_HOME: Partial<
  Record<BuiltInPublicSiteKey, Partial<Record<AppLocale, SeoCopy>>>
> = {
  "balayi-villacisi": {
    en: {
      title: "Honeymoon Villas in Turkey with Private Pool | Balayı Villacısı",
      description:
        "Couples-only honeymoon villas in Kalkan, Kaş and Fethiye. Private pools, jacuzzi options and TÜRSAB-backed booking.",
    },
    de: {
      title: "Flitterwochen-Villa Türkei mit privatem Pool | Balayı Villacısı",
      description:
        "Villen für Paare und Flitterwochen an der türkischen Küste. Privater Pool, Jacuzzi und sichere Buchung.",
    },
  },
  "tatil-villacisi": {
    en: {
      title: "Family Villa Rental Turkey | Tatil Villacısı",
      description:
        "Private-pool villas for families and groups in Antalya, Muğla and Aegean coast. Compare availability and book securely.",
    },
    de: {
      title: "Familien-Villa Türkei mieten | Tatil Villacısı",
      description:
        "Ferienhäuser mit privatem Pool für Familien und Freundesgruppen. Verfügbarkeit prüfen und sicher buchen.",
    },
  },
  "glamping-turkey": {
    en: {
      title: "Glamping Turkey — Bungalows & Domes in Nature",
      description:
        "Bungalows and dome stays in Kalkan and Aegean nature. Quiet getaways; no hotel or tour listings on this site.",
    },
    de: {
      title: "Glamping Turkey — Bungalows & Domes",
      description:
        "Bungalows und Dome in der Natur. Ruhige Auszeit an der türkischen Küste.",
    },
  },
};

function asLocale(locale: string): AppLocale {
  const supported = [
    "tr",
    "en",
    "de",
    "fr",
    "es",
    "bg",
    "el",
    "zh",
    "ru",
  ] as const;
  if ((supported as readonly string[]).includes(locale)) return locale as AppLocale;
  return "en";
}

/** Ana sayfa: TR’de host seoTitle/seoDescription; yabancıda markaya özgü kopya. */
export function resolvePublicHomeSeo(
  site: PublicSiteProfile,
  locale: string
): SeoCopy {
  if (locale === "tr") {
    return {
      title: site.seoTitle,
      description: site.seoDescription,
    };
  }
  const keyed = site.key as BuiltInPublicSiteKey;
  const branded = FOREIGN_HOME[keyed]?.[asLocale(locale)];
  if (branded) return branded;
  if (site.key === "tatildeyiz") return homeSeo(locale);
  const base = homeSeo(locale);
  return {
    title: `${site.brandName} | ${base.title}`,
    description: base.description,
  };
}