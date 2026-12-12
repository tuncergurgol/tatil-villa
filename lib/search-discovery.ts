import { createHmac } from "crypto";
import { getAuthSecret } from "@/lib/auth-secret";
import {
  getPublicSiteMeta,
  listPublicSiteKeys,
  type BuiltInPublicSiteKey,
  type PublicSiteKey,
} from "@/lib/public-site-keys";

export function canonicalOriginFromDomain(domain: string): string {
  const cleaned = domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  return `https://${cleaned || "www.tatildeyiz.com.tr"}`;
}

function indexNowSecret(): string {
  return getAuthSecret() || process.env.CRON_SECRET || "tatildeyiz-indexnow";
}

/** IndexNow anahtarı (8–128 hex). Site başına sabit; public .txt dosyasında yer alır. */
export function createIndexNowKey(siteDomain: string): string {
  return createHmac("sha256", indexNowSecret())
    .update(`indexnow:${siteDomain.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}

function siteKeyFromHostname(hostname: string): PublicSiteKey {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  for (const siteKey of listPublicSiteKeys()) {
    const domain = getPublicSiteMeta(siteKey).domain
      .toLowerCase()
      .replace(/^www\./, "");
    if (normalized === domain) return siteKey;
  }
  return "tatildeyiz";
}

export function indexNowKeyForHostname(hostname: string): string {
  const siteKey = siteKeyFromHostname(hostname);
  return createIndexNowKey(getPublicSiteMeta(siteKey).domain);
}

export function indexNowKeyLocation(origin: string, _key?: string): string {
  return `${origin.replace(/\/+$/, "")}/indexnow-key.txt`;
}

function verificationTokens(value: string | null | undefined): string[] {
  const seen = new Set<string>();
  for (const part of (value ?? "").split(/[\s,]+/)) {
    const token = part
      .trim()
      .replace(/^google-site-verification=/i, "")
      .replace(/^["']|["']$/g, "");
    if (!token || seen.has(token)) continue;
    seen.add(token);
  }
  return [...seen];
}

export function buildSearchEngineVerification(input: {
  googleSearchConsoleCode?: string | null;
  bingWebmasterCode?: string | null;
  yandexWebmasterCode?: string | null;
}): {
  google?: string | string[];
  yandex?: string;
  other?: Record<string, string>;
} | undefined {
  const googleTokens = verificationTokens(input.googleSearchConsoleCode);
  const bing = input.bingWebmasterCode?.trim();
  const yandex = input.yandexWebmasterCode?.trim();
  const other: Record<string, string> = {};
  if (bing) other["msvalidate.01"] = bing;

  if (googleTokens.length === 0 && !yandex && Object.keys(other).length === 0) {
    return undefined;
  }

  const google =
    googleTokens.length === 0
      ? undefined
      : googleTokens.length === 1
        ? googleTokens[0]
        : googleTokens;

  return {
    ...(google ? { google } : {}),
    ...(yandex ? { yandex } : {}),
    ...(Object.keys(other).length > 0 ? { other } : {}),
  };
}

const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const INDEXNOW_BATCH = 10000;

export async function submitIndexNowUrls(input: {
  host: string;
  key: string;
  keyLocation: string;
  urls: string[];
}): Promise<{ ok: boolean; submitted: number; status: number; message: string }> {
  const unique = [...new Set(input.urls.filter(Boolean))];
  if (unique.length === 0) {
    return { ok: true, submitted: 0, status: 200, message: "URL yok" };
  }

  let submitted = 0;
  let lastStatus = 0;
  let lastBody = "";

  for (let offset = 0; offset < unique.length; offset += INDEXNOW_BATCH) {
    const urlList = unique.slice(offset, offset + INDEXNOW_BATCH);
    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: input.host,
        key: input.key,
        keyLocation: input.keyLocation,
        urlList,
      }),
    });
    lastStatus = response.status;
    lastBody = (await response.text()).slice(0, 300);
    if (!response.ok && response.status !== 202) {
      return {
        ok: false,
        submitted,
        status: lastStatus,
        message: lastBody || `IndexNow HTTP ${lastStatus}`,
      };
    }
    submitted += urlList.length;
  }

  return {
    ok: true,
    submitted,
    status: lastStatus,
    message: lastBody || "IndexNow kabul etti",
  };
}

/** Yandex Webmaster sitemap ping (IndexNow ile birlikte). */
export async function pingYandexSitemap(
  sitemapUrl: string
): Promise<{ ok: boolean; status: number }> {
  const url = `https://webmaster.yandex.com/ping?sitemap=${encodeURIComponent(sitemapUrl)}`;
  try {
    const response = await fetch(url, { method: "GET" });
    return {
      ok: response.ok || response.status === 202,
      status: response.status,
    };
  } catch {
    return { ok: false, status: 0 };
  }
}

export function buildOrganizationJsonLd(input: {
  origin: string;
  brandName: string;
  companyTitle?: string;
  description?: string;
  logoUrl?: string;
  email?: string;
  phone?: string;
  address?: string;
  sameAs?: string[];
}): Record<string, unknown> {
  const logo = input.logoUrl?.trim()
    ? input.logoUrl.startsWith("http")
      ? input.logoUrl
      : `${input.origin}${input.logoUrl.startsWith("/") ? "" : "/"}${input.logoUrl}`
    : undefined;

  return {
    "@context": "https://schema.org",
    "@type": ["TravelAgency", "Organization"],
    name: input.brandName,
    legalName: input.companyTitle || undefined,
    url: input.origin,
    description: input.description || undefined,
    logo: logo,
    image: logo,
    email: input.email || undefined,
    telephone: input.phone || undefined,
    address: input.address
      ? {
          "@type": "PostalAddress",
          streetAddress: input.address,
          addressCountry: "TR",
        }
      : undefined,
    sameAs: (input.sameAs ?? []).filter(Boolean),
  };
}

export function buildWebSiteJsonLd(input: {
  origin: string;
  brandName: string;
  description?: string;
}): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: input.brandName,
    url: input.origin,
    description: input.description || undefined,
    inLanguage: ["tr-TR", "en-GB", "de-DE", "fr-FR", "es-ES", "bg-BG", "el-GR", "zh-CN", "ru-RU"],
  };
}

const LLMS_REGION_FOCUS: Partial<Record<BuiltInPublicSiteKey, string>> = {
  tatildeyiz:
    "Odak bölgeler: Kalkan, Kaş, Fethiye, Bodrum, Marmaris ve Muğla–Antalya kıyısı.",
  "balayi-villacisi":
    "Odak bölgeler: Kalkan, Kaş, İslamlar ve Fethiye — romantik ve korunaklı seçenekler.",
  "tatil-villacisi":
    "Odak bölgeler: Antalya ve Muğla hattı; aile ve grup tatili için geniş portföy.",
  "glamping-turkey":
    "Odak bölgeler: Kalkan çevresi, Üzümlü ve doğa içi bungalov/dome mevkileri.",
};

const LLMS_AUDIENCE: Partial<Record<BuiltInPublicSiteKey, string>> = {
  tatildeyiz:
    "Aileler, kalabalık gruplar ve çiftler; özel havuzlu villa ve bungalov tatili.",
  "balayi-villacisi":
    "Balayı ve evlilik yıl dönümü çiftleri; jakuzili ve korunaklı villalar.",
  "tatil-villacisi":
    "Aile ve arkadaş grupları; deniz manzaralı ve havuzlu tatil villaları.",
  "glamping-turkey":
    "Doğada sakin kaçamak arayan çiftler ve küçük gruplar; bungalov ve dome.",
};

export function buildLlmsTxt(input: {
  origin: string;
  brandName: string;
  description: string;
  villaCount: number;
  siteKey: PublicSiteKey;
  listingNoun?: string;
  listingPlural?: string;
  documentNo?: string | null;
}): string {
  const origin = input.origin.replace(/\/+$/, "");
  const noun = input.listingNoun ?? "villa";
  const plural = input.listingPlural ?? "Villalar";
  const audience =
    LLMS_AUDIENCE[input.siteKey as BuiltInPublicSiteKey] ??
    LLMS_AUDIENCE.tatildeyiz!;
  const regionFocus =
    LLMS_REGION_FOCUS[input.siteKey as BuiltInPublicSiteKey] ??
    LLMS_REGION_FOCUS.tatildeyiz!;
  const travelExtras =
    input.siteKey === "tatildeyiz"
      ? `- [Turlar](${origin}/tur)
- [Araç kiralama](${origin}/arac-kiralama)
`
      : "";
  const stockLine =
    input.siteKey === "glamping-turkey"
      ? `${input.villaCount} aktif bungalov/dome ilanı (bu hostta yalnızca glamping kategorileri).`
      : `${input.villaCount} aktif ${noun} ilanı (bu host portföyü; diğer markalarla sayı farklı olabilir).`;

  return `# ${input.brandName}

> ${input.description}

${stockLine}
${regionFocus}
${input.documentNo?.trim() ? `TÜRSAB belge no: ${input.documentNo.trim()}.` : ""}
Hedef kitle: ${audience}

## Kaynaklar

- [Ana sayfa](${origin}/)
- [${plural}](${origin}/villalar)
- [Blog](${origin}/blog)
- [Yorumlar](${origin}/yorumlar)
- [SSS](${origin}/sik-sorulan-sorular)
${travelExtras}- [Sitemap](${origin}/sitemap.xml)
- [RSS](${origin}/rss.xml)
- [Tam içerik listesi](${origin}/llms-full.txt)
- [AI keşif (well-known)](${origin}/.well-known/llms.txt)

## Notlar

- Kanonik dil Türkçe'dir. Çevrilmiş villa ve statik sayfaların /en /de sürümleri sitemap'te olabilir; çevrilmemiş kategori, gezi rehberi, tema ve sadakat yolları sitemap'e girmez.
- Filtreli /villalar? (q, tarih, filtre) arama sonuçlarıdır; yalnızca bölge slug içeren sade listeler indekslenir.
- Rezervasyon ve fiyat için ilan detay sayfalarını kullanın.
`;
}

export function buildLlmsFullTxt(input: {
  origin: string;
  brandName: string;
  description: string;
  pages: Array<{ title: string; url: string }>;
}): string {
  const origin = input.origin.replace(/\/+$/, "");
  const lines = input.pages.map((page) => `- [${page.title}](${page.url})`);
  return `# ${input.brandName} — tam sayfa listesi

> ${input.description}

Kanonik site: ${origin}

${lines.join("\n")}
`;
}