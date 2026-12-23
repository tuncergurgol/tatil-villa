import { PUBLIC_SITE_KEYS, PUBLIC_SITE_META } from "@/lib/public-site-keys";

const FOREIGN_LOCALES = new Set([
  "en",
  "de",
  "fr",
  "es",
  "bg",
  "el",
  "zh",
  "ru",
]);

const USER_AGENT = "TatildeyizSeoGeoAudit/1.0";

export type SeoGeoPageProbe = {
  url: string;
  status: number;
  title: string;
  description: string;
  h1: string;
  ogTitle: string;
  robots: string;
  canonical: string;
  jsonLdTypes: string[];
  searchActionTarget: string;
  error?: string;
};

export type SeoGeoSitemapStats = {
  status: number;
  total: number;
  turkish: number;
  foreign: number;
  /** /en… kategori, gezi-rehberi, tema, sadakat (çevrilmemiş; sitemap’te olmamalı). */
  foreignUntranslated: number;
  kategori: number;
  rehber: number;
  tema: number;
  blog: number;
  villalar: number;
  error?: string;
};

const SITEMAP_FOREIGN_NOINDEX_ROOTS = new Set([
  "kategori",
  "gezi-rehberi",
  "tema",
  "sadakat",
]);

export type SeoGeoSiteAudit = {
  key: string;
  label: string;
  domain: string;
  origin: string;
  home: SeoGeoPageProbe;
  robotsTxtStatus: number;
  aiCrawlersAllowed: boolean;
  sitemapDeclared: boolean;
  discovery: { path: string; status: number }[];
  llmsStatus: number;
  llmsListingCount: number | null;
  llmsListingLabel: string;
  llmsClaimsForeignUnindexed: boolean;
  llmsMentionsTourOrCar: boolean;
  llmsExcerpt: string;
  sitemap: SeoGeoSitemapStats;
  foreignCategory?: SeoGeoPageProbe;
  foreignGuide?: SeoGeoPageProbe;
  foreignLoyalty?: SeoGeoPageProbe;
  turkishCategory?: SeoGeoPageProbe;
  error?: string;
};

export type SeoGeoFinding = {
  severity: "yuksek" | "orta" | "bilgi";
  topic: string;
  evidence: string;
  change: string;
  open: boolean;
};

export type SeoGeoAudit = {
  ranAt: string;
  sites: SeoGeoSiteAudit[];
  findings: SeoGeoFinding[];
  sharedDescription: boolean;
  foreignSharePercent: number;
};

function originOf(domain: string) {
  const host = domain.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return `https://${host}`;
}

function decodeHtml(value: string) {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function attr(html: string, key: string) {
  const pattern = new RegExp(
    `<meta\\b[^>]*\\b(?:name|property)\\s*=\\s*["']${key}["'][^>]*>`,
    "i"
  );
  const tag = html.match(pattern)?.[0] ?? "";
  if (!tag) {
    const reverse = new RegExp(
      `<meta\\b[^>]*\\bcontent\\s*=\\s*["'][^"']*["'][^>]*\\b(?:name|property)\\s*=\\s*["']${key}["'][^>]*>`,
      "i"
    );
    const other = html.match(reverse)?.[0] ?? "";
    const content = other.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] ?? "";
    return decodeHtml(content);
  }
  const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] ?? "";
  return decodeHtml(content);
}

function parsePage(url: string, status: number, html: string): SeoGeoPageProbe {
  const title = decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const h1 = decodeHtml(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const canonical = decodeHtml(
    html.match(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>/i)?.[0]
      ?.match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1] ?? ""
  );
  const types = new Set<string>();
  let searchActionTarget = "";
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    try {
      collectJsonLd(JSON.parse(match[1] ?? ""), types, (target) => {
        if (!searchActionTarget && target) searchActionTarget = target;
      });
    } catch {
      // Bozuk JSON-LD ölçümü düşürmesin.
    }
  }
  return {
    url,
    status,
    title,
    description: attr(html, "description"),
    h1,
    ogTitle: attr(html, "og:title"),
    robots: attr(html, "robots"),
    canonical,
    jsonLdTypes: [...types],
    searchActionTarget,
  };
}

function collectJsonLd(
  node: unknown,
  types: Set<string>,
  onSearch: (target: string) => void
) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLd(item, types, onSearch);
    return;
  }
  const record = node as Record<string, unknown>;
  const type = record["@type"];
  const typeList = Array.isArray(type) ? type : type ? [type] : [];
  for (const item of typeList) {
    if (typeof item === "string") types.add(item);
  }
  if (typeList.includes("SearchAction")) {
    const target = record.target;
    if (typeof target === "string") onSearch(target);
    else if (target && typeof target === "object") {
      const template = (target as { urlTemplate?: unknown }).urlTemplate;
      if (typeof template === "string") onSearch(template);
    }
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === "object") collectJsonLd(value, types, onSearch);
  }
}

async function fetchText(url: string, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xml,text/plain,*/*",
      },
    });
    const body = await response.text();
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function probePage(url: string): Promise<SeoGeoPageProbe> {
  try {
    const result = await fetchText(url, 45_000);
    if (result.status >= 400) {
      return {
        url,
        status: result.status,
        title: "",
        description: "",
        h1: "",
        ogTitle: "",
        robots: "",
        canonical: "",
        jsonLdTypes: [],
        searchActionTarget: "",
        error: `HTTP ${result.status}`,
      };
    }
    return parsePage(url, result.status, result.body);
  } catch (error) {
    return {
      url,
      status: 0,
      title: "",
      description: "",
      h1: "",
      ogTitle: "",
      robots: "",
      canonical: "",
      jsonLdTypes: [],
      searchActionTarget: "",
      error: error instanceof Error ? error.message : "İstek başarısız",
    };
  }
}

function pathOf(loc: string) {
  try {
    return new URL(loc).pathname || "/";
  } catch {
    return loc.startsWith("/") ? loc : `/${loc}`;
  }
}

function classifyPath(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  let locale = "tr";
  if (parts[0] && FOREIGN_LOCALES.has(parts[0])) {
    locale = parts[0];
    parts.shift();
  }
  return { locale, root: parts[0] ?? "", key: parts.join("/") };
}

function summarizeSitemap(status: number, xml: string): SeoGeoSitemapStats & {
  foreignCategoryUrl: string;
  turkishCategoryUrl: string;
} {
  const kategori = new Set<string>();
  const rehber = new Set<string>();
  const tema = new Set<string>();
  const blog = new Set<string>();
  const villalar = new Set<string>();
  let total = 0;
  let turkish = 0;
  let foreign = 0;
  let foreignUntranslated = 0;
  let foreignCategoryUrl = "";
  let turkishCategoryUrl = "";
  const locRe = /<loc>([^<]+)<\/loc>/gi;
  let match: RegExpExecArray | null;
  while ((match = locRe.exec(xml))) {
    const loc = decodeHtml(match[1] ?? "");
    if (!loc) continue;
    total += 1;
    const path = pathOf(loc);
    const classified = classifyPath(path);
    if (classified.locale === "tr") turkish += 1;
    else foreign += 1;
    if (
      classified.locale !== "tr" &&
      SITEMAP_FOREIGN_NOINDEX_ROOTS.has(classified.root)
    ) {
      foreignUntranslated += 1;
    }
    if (classified.root === "kategori") {
      kategori.add(classified.key);
      if (classified.locale !== "tr" && !foreignCategoryUrl) foreignCategoryUrl = loc;
      if (classified.locale === "tr" && !turkishCategoryUrl) turkishCategoryUrl = loc;
    } else if (classified.root === "gezi-rehberi") rehber.add(classified.key);
    else if (classified.root === "tema") tema.add(classified.key);
    else if (classified.root === "blog") blog.add(classified.key);
    else if (classified.root === "villalar") villalar.add(classified.key);
  }
  return {
    status,
    total,
    turkish,
    foreign,
    foreignUntranslated,
    kategori: kategori.size,
    rehber: rehber.size,
    tema: tema.size,
    blog: blog.size,
    villalar: villalar.size,
    foreignCategoryUrl,
    turkishCategoryUrl,
  };
}

function isNoindex(robots: string) {
  return /noindex/i.test(robots);
}

function brandRepeated(title: string, label: string, domain: string) {
  const parts = title
    .split("|")
    .map((part) => part.trim().toLocaleLowerCase("tr-TR"))
    .filter(Boolean);
  const needles = [label, domain.replace(/^www\./, "")]
    .map((item) => item.toLocaleLowerCase("tr-TR"))
    .filter((item) => item.length > 3);
  let hits = 0;
  for (const part of parts) {
    if (needles.some((needle) => part.includes(needle))) hits += 1;
  }
  return hits > 1;
}

function buildFindings(sites: SeoGeoSiteAudit[]): SeoGeoFinding[] {
  const homes = sites.filter((site) => site.home.description);
  const descriptions = new Set(homes.map((site) => site.home.description));
  const sharedDescription = homes.length > 1 && descriptions.size === 1;
  const descriptionLength = homes[0]?.home.description.length ?? 0;
  const foreignIndexed = sites.filter((site) => {
    const pages = [site.foreignCategory, site.foreignGuide].filter(Boolean) as SeoGeoPageProbe[];
    return pages.some((page) => page.status === 200 && !isNoindex(page.robots));
  });
  const loyaltyOk = sites.every(
    (site) => !site.foreignLoyalty || site.foreignLoyalty.status !== 200 || isNoindex(site.foreignLoyalty.robots)
  );
  const villaSites = sites.filter((site) => site.key !== "glamping-turkey");
  const listingCounts = villaSites
    .map((site) => site.llmsListingCount)
    .filter((count): count is number => count != null);
  const villaLlmsBodies = villaSites.map((site) => site.llmsExcerpt);
  const sameInventory =
    listingCounts.length >= 2 &&
    new Set(listingCounts).size === 1 &&
    new Set(villaLlmsBodies).size === 1;
  const doubleBrand = sites.filter(
    (site) =>
      brandRepeated(site.home.title, site.label, site.domain) ||
      brandRepeated(site.foreignGuide?.title ?? "", site.label, site.domain) ||
      brandRepeated(site.turkishCategory?.title ?? "", site.label, site.domain)
  );
  const wrongBrand = sites.filter(
    (site) =>
      site.key === "glamping-turkey" &&
      /tatildeyiz/i.test(site.turkishCategory?.title ?? "")
  );
  const llmsContradiction = sites.filter(
    (site) =>
      site.llmsClaimsForeignUnindexed && site.sitemap.foreignUntranslated > 0
  );
  const searchAction = sites.filter((site) =>
    /\/villalar\?q=/i.test(site.home.searchActionTarget)
  );
  const thinGuides = sites.filter((site) => site.sitemap.rehber > 0 && site.sitemap.rehber <= 8);
  const tourOnAll = sites.filter(
    (site) => site.key !== "tatildeyiz" && site.llmsMentionsTourOrCar
  );

  return [
    {
      severity: "yuksek",
      topic: "Marka başlığı ve açıklaması",
      evidence: sharedDescription
        ? `Dört ana sayfa aynı ${descriptionLength} karakterlik açıklamayı kullanıyor.`
        : "Ana sayfa açıklamaları bu taramada ayrışmış.",
      change:
        "Her host kendi seoTitle ve seoDescription değerini kullansın. Glamping villa sorgusundan çıksın.",
      open: sharedDescription,
    },
    {
      severity: "yuksek",
      topic: "Yabancı dilde indekslenen Türkçe sayfa",
      evidence: foreignIndexed.length
        ? `${foreignIndexed.map((site) => site.domain).join(", ")} üzerinde /en kategori veya gezi rehberi index, follow.`
        : "Örnek yabancı kategori ve rehber adresleri noindex.",
      change:
        "Çevrilmemiş dil kopyası dizinden çıksın ve sitemap’e girmesin. Sayfa robots’u layout noindex’ini ezmemeli.",
      open: foreignIndexed.length > 0,
    },
    {
      severity: "orta",
      topic: "Üç domainde aynı villa envanteri",
      evidence: sameInventory
        ? `Villa siteleri llms.txt içinde aynı ilan sayısını yazıyor: ${listingCounts[0]}.`
        : "Villa sitelerinin ilan sayıları bu taramada farklı.",
      change:
        "İlan gövdesine marka açısı ekleyin. Aynı cümle üç hostta durmasın.",
      open: sameInventory,
    },
    {
      severity: "orta",
      topic: "Çift marka ve yanlış marka",
      evidence: [
        doubleBrand.length
          ? `Başlıkta marka birden fazla: ${doubleBrand.map((site) => site.domain).join(", ")}.`
          : "",
        wrongBrand.length
          ? "Glamping kategori başlığında hâlâ Tatildeyiz geçiyor."
          : "",
      ]
        .filter(Boolean)
        .join(" ") || "Başlıklarda çift veya yanlış marka görülmedi.",
      change:
        "Title şablonunda marka bir kez geçsin. Tesis SEO başlığı yayınlayan hostun markasını taşısın.",
      open: doubleBrand.length > 0 || wrongBrand.length > 0,
    },
    {
      severity: "orta",
      topic: "llms.txt kimliği",
      evidence: tourOnAll.length
        ? `${tourOnAll.length} sitede llms.txt tur veya araç kiralama bağlantısı taşıyor.`
        : "llms.txt tur ve araç kiralama bağlantısı taşımıyor.",
      change:
        "Marka, belge no, bölgeler, stok ve kime uygun olduğu ayrı yazılsın. Glamping metninden tur, otel ve bilet çıksın.",
      open: tourOnAll.length > 0,
    },
    {
      severity: "orta",
      topic: "Çelişen indeks talimatı",
      evidence: llmsContradiction.length
        ? "llms.txt yabancı öneklerin dizine eklenmediğini yazıyor; sitemap bu adresleri basıyor."
        : "llms.txt ile sitemap yabancı dil kararı çelişmiyor.",
      change: "Metin, sitemap ve robots aynı kararı söylesin.",
      open: llmsContradiction.length > 0,
    },
    {
      severity: "orta",
      topic: "Arama eylemi",
      evidence: searchAction.length
        ? "WebSite şeması /villalar?q= hedefine gidiyor. Bu adres noindex."
        : "SearchAction noindex bir liste adresine bağlı değil.",
      change: "Arama hedefi indekslenen bir yol olsun ya da SearchAction kalksın.",
      open: searchAction.length > 0,
    },
    {
      severity: "bilgi",
      topic: "Konu derinliği",
      evidence: thinGuides.length
        ? `Gezi rehberi sayısı ${thinGuides.map((site) => `${site.label} ${site.sitemap.rehber}`).join(", ")}. Tema sayısı düşük kalırsa balayı ve glamping kendi sorusunu taşımaz.`
        : "Rehber sayısı sekizin üzerine çıkmış.",
      change:
        "Rehber ve blog markaya göre ayrılsın. Balayı ve glamping kendi soru-cevap cümlelerini taşısın.",
      open: thinGuides.length > 0,
    },
    {
      severity: "bilgi",
      topic: "Sadakat yabancı adresi",
      evidence: loyaltyOk
        ? "İngilizce sadakat adresi noindex."
        : "İngilizce sadakat adresi index açık.",
      change: "Sadakat yabancı kopyası noindex kalsın.",
      open: !loyaltyOk,
    },
  ];
}

async function auditSite(key: (typeof PUBLIC_SITE_KEYS)[number]): Promise<SeoGeoSiteAudit> {
  const meta = PUBLIC_SITE_META[key];
  const origin = originOf(meta.domain);
  const home = await probePage(`${origin}/`);
  let robotsTxtStatus = 0;
  let aiCrawlersAllowed = false;
  let sitemapDeclared = false;
  let llmsStatus = 0;
  let llmsListingCount: number | null = null;
  let llmsListingLabel = "";
  let llmsClaimsForeignUnindexed = false;
  let llmsMentionsTourOrCar = false;
  let llmsExcerpt = "";
  let sitemap: SeoGeoSitemapStats = {
    status: 0,
    total: 0,
    turkish: 0,
    foreign: 0,
    foreignUntranslated: 0,
    kategori: 0,
    rehber: 0,
    tema: 0,
    blog: 0,
    villalar: 0,
  };
  let foreignCategoryUrl = "";
  let turkishCategoryUrl = "";
  let error = "";

  try {
    const robots = await fetchText(`${origin}/robots.txt`, 30_000);
    robotsTxtStatus = robots.status;
    aiCrawlersAllowed =
      /GPTBot/i.test(robots.body) &&
      /ClaudeBot/i.test(robots.body) &&
      /PerplexityBot/i.test(robots.body);
    sitemapDeclared = /Sitemap:/i.test(robots.body);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : "robots.txt okunamadı";
  }

  const discovery: { path: string; status: number }[] = [];
  for (const path of ["/llms-full.txt", "/rss.xml", "/indexnow-key.txt"]) {
    try {
      const result = await fetchText(`${origin}${path}`, 30_000);
      discovery.push({ path, status: result.status });
    } catch {
      discovery.push({ path, status: 0 });
    }
  }

  try {
    const llms = await fetchText(`${origin}/llms.txt`, 30_000);
    llmsStatus = llms.status;
    const stock = llms.body.match(
      /(\d+)\s+aktif\s+(?:villa|tesis|bungalov)/i
    );
    if (stock) {
      llmsListingCount = Number(stock[1]);
      llmsListingLabel = stock[0].toLocaleLowerCase("tr-TR").includes("bungalov")
        ? "bungalov"
        : stock[0].toLocaleLowerCase("tr-TR").includes("tesis")
          ? "tesis"
          : "villa";
    }
    llmsClaimsForeignUnindexed =
      /dizine eklenmez|indekslenmez|not indexed|noindex/i.test(llms.body);
    llmsMentionsTourOrCar =
      key !== "tatildeyiz" &&
      /\/tur\b|araç kiralama|arac-kiralama|\/otel\b|\/bilet\b/i.test(llms.body);
    llmsExcerpt = llms.body.replace(/\s+/g, " ").trim().slice(0, 280);
  } catch (cause) {
    error = error || (cause instanceof Error ? cause.message : "llms.txt okunamadı");
  }

  try {
    const xml = await fetchText(`${origin}/sitemap.xml`, 120_000);
    const summary = summarizeSitemap(xml.status, xml.body);
    foreignCategoryUrl = summary.foreignCategoryUrl;
    turkishCategoryUrl = summary.turkishCategoryUrl;
    sitemap = {
      status: summary.status,
      total: summary.total,
      turkish: summary.turkish,
      foreign: summary.foreign,
      kategori: summary.kategori,
      rehber: summary.rehber,
      tema: summary.tema,
      blog: summary.blog,
      villalar: summary.villalar,
      error: summary.total === 0 ? "Sitemap adresi boş veya XML değil" : undefined,
    };
  } catch (cause) {
    sitemap = {
      ...sitemap,
      error: cause instanceof Error ? cause.message : "sitemap okunamadı",
    };
  }

  const [foreignCategory, foreignGuide, foreignLoyalty, turkishCategory] =
    await Promise.all([
      foreignCategoryUrl ? probePage(foreignCategoryUrl) : Promise.resolve(undefined),
      probePage(`${origin}/en/gezi-rehberi/kalkan`),
      probePage(`${origin}/en/sadakat`),
      turkishCategoryUrl ? probePage(turkishCategoryUrl) : Promise.resolve(undefined),
    ]);

  return {
    key,
    label: meta.label,
    domain: meta.domain,
    origin,
    home,
    robotsTxtStatus,
    aiCrawlersAllowed,
    sitemapDeclared,
    discovery,
    llmsStatus,
    llmsListingCount,
    llmsListingLabel,
    llmsClaimsForeignUnindexed,
    llmsMentionsTourOrCar,
    llmsExcerpt,
    sitemap,
    foreignCategory,
    foreignGuide,
    foreignLoyalty,
    turkishCategory,
    error: error || undefined,
  };
}

export async function runSeoGeoAudit(now = new Date()): Promise<SeoGeoAudit> {
  const sites: SeoGeoSiteAudit[] = [];
  for (const key of PUBLIC_SITE_KEYS) {
    sites.push(await auditSite(key));
  }
  const total = sites.reduce((sum, site) => sum + site.sitemap.total, 0);
  const foreign = sites.reduce((sum, site) => sum + site.sitemap.foreign, 0);
  const descriptions = new Set(
    sites.map((site) => site.home.description).filter(Boolean)
  );
  const ranAt = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(now);
  return {
    ranAt,
    sites,
    findings: buildFindings(sites),
    sharedDescription: descriptions.size === 1 && sites.length > 1,
    foreignSharePercent: total > 0 ? Math.round((foreign / total) * 100) : 0,
  };
}
