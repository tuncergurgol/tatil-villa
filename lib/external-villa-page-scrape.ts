/**
 * Public villa sayfalarından (HTML / site AJAX) fiyat periyodu + müsaitlik çeker.
 * API verilmez; ajans olarak public sayfayı okur.
 *
 * Destek:
 * - heryervillam.com (HTML fiyat tablosu + takvim)
 * - villavillam.com.tr / villacim.com.tr (NEXT_DATA id + api PriceList/Availability; CF 403 → Playwright yedek)
 * - tatilpremium.com (RSC routingData id + api.tatilpremium.com PriceList/Availability)
 * - akdenizvillam.com (Next.js RSC gömülü prices_data / availabilitys_data)
 * - akdenizdevilla.com (HTML Gecelik/Haftalık dönem + calendarBox booked takvim)
 * - villavakti.com (sezon fiyat tablosu + api.php villa_dates takvim)
 * - villaciniz.com.tr / villapaketi.com / villayolu.com (routingData id + api PriceList/Availability)
 * - villaekstra.com (routingData id + api2.villaekstra.com PriceList/Availability; CF 403 olursa fiyat uydurulmaz)
 * - mustakilvillam.com / villakilavuzu.com / ovillam.com (routingData id + api PriceList/Availability)
 * - myvillacity.com (TurizmPlus seasonalRates; eski sitede routingData + PriceList)
 * - luxuryvillam.com (window.VILLA_CALENDAR gömülü günlük fiyat + müsaitlik)
 * - hepsivilla.com (api.hepsivilla.com PriceList/Availability; CF 403 → proxy/Playwright; eski HTML price_block yedek)
 * - kastavillam.com (li.price_block data-day1 + span.dt + AJAX cal.do takvim; hepsivilla HTML ailesi)
 * - elitvillam.com (aylık haftalık fiyat + AJAX cal.do; data-p gecelik)
 * - villakalkan.com.tr (Nuxt __NUXT__ price_list_1 + calendar)
 * - tatilvillamda.com / villamgayrimenkul.com (gömülü fiyat_yazilan_tarihler + dolutarihler)
 * - kaskavilla.com (Nuxt __NUXT__ priceTable + frontapi/periyotlar takvim)
 * - villaevreni.com (aynı panel altyapısı)
 * - tatilvillasi.com.tr (prices_function + availabilitys_function API)
 * - yazlikvillaci.com.tr (pricingTable2 + /calendar müsaitlik)
 * - dalvillalari.com / yazvillalari.com / Boceksoft (HTML dönem + POST /ajax/villatarih)
 * - yazlikcim.com.tr (Boceksoft takvim; günlük fiyat yoksa schema/sezon fallback)
 * - risusvillatatili.com / KVT (pricing-item + fake-calendar villatarih)
 * - tatilkentim.com (pricing-item gecelik/haftalık + /villa/{id}/calendar)
 * - villasayfam.com (api.villasayfam.com pricePeriods + availability)
 * - villaoteltatili.com (Bravo/VillaSistem liketablerow + loadDates takvim)
 * - rezervasyonyap.tr (priceRules + günlük is_available takvim)
 * - villareyonu.com (RSC id + api.villareyonu.com PriceList/Availability)
 * - myworldvilla.com (RSC routingData id + api.myworldvilla.com PriceList/Availability)
 * - birvillas.com / birvillas.com.tr (Next.js RSC listing + dynamicPricing + disabledDates)
 * - villadenizi.com.tr / Plato-Macrovilla (__NEXT_DATA__ villa.prices + villa.dates)
 * - egetatilevleri.com.tr (booking-seasonal-pricings + booking-availability-ranges JSON)
 * - labirentfethiye.com (RSC prices + bookedRanges)
 * - Benzer Next.js villa siteleri (__NEXT_DATA__ period/booking anahtarları)
 * - Genel HTML: data-price + tarih aralığı
 */

import type { VillaDayOccupancy, VillaPeriodCurrency } from "@prisma/client";
import {
  calculateDiscountAmounts,
  deriveNightlyFromWeekly,
  deriveWeeklyFromNightly,
  deriveWithoutCommissionFromCommissioned,
} from "@/lib/villa-period-pricing";
import {
  addDaysToDateKey,
  compareDates,
  enumerateDateKeys,
  parseDateKey,
  startOfDay,
  toDateKey,
} from "@/lib/villa-period-calendar";
import type { MappedVillaPricePeriod } from "@/lib/tatildeyiz-period-import";
import { sleep } from "@/lib/tatildeyiz-gallery";
import { fillMissingVillaPeriodPaymentRates } from "@/lib/villa-period-payment-rates";
import {
  hasExternalScrapeProxy,
  isBlockedHttpError,
  looksLikeCloudflareChallenge,
  withVillaBrowserSession,
} from "@/lib/external-villa-browser-fetch";
import { scrapeHttpFetch } from "@/lib/external-scrape-http";
import { warningDeclaresNoPublishedPrice } from "@/lib/external-villa-no-price-info";
import { parseTurizmplusVilla } from "@/lib/turizmplus-villa";

export type ScrapedVillaPage = {
  sourceHost: string;
  strategy:
    | "boceksoft"
    | "yazlikcim"
    | "next_data"
    | "html_periods"
    | "heryervillam"
    | "villavillam"
    | "villacim"
    | "tatilpremium"
    | "villapaketi"
    | "villaciniz"
    | "villayolu"
    | "mustakilvillam"
    | "myvillacity"
    | "villakilavuzu"
    | "ovillam"
    | "villaekstra"
    | "luxuryvillam"
    | "akdenizvillam"
    | "akdenizdevilla"
    | "villavakti"
    | "product_detail_rsc"
    | "hepsivilla"
    | "elitvillam"
    | "villakalkan"
    | "yazlikvillaci"
    | "kvt"
    | "tatilkentim"
    | "villasayfam"
    | "villaoteltatili"
    | "tatilvillamda"
    | "kaskavilla"
    | "villaevreni"
    | "tatilvillasi"
    | "villajoye"
    | "rezervasyonyap"
    | "villareyonu"
    | "myworldvilla"
    | "birvillas"
    | "plato_macrovilla"
    | "egetatilevleri"
    | "labirent"
    | "turizmplus"
    | "kiralikvilladatatil";
  pageTitle: string | null;
  periods: MappedVillaPricePeriod[];
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  /** Aynı gün çıkış+giriş (hepsivilla `inout` vb.) — occupancyCheckIn yazılır. */
  checkInDateKeys?: Set<string>;
  warnings: string[];
};

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const FETCH_HEADERS: HeadersInit = {
  "User-Agent": BROWSER_UA,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
};

/** Sayfalar arası / AJAX arası nazik bekleme. */
export const EXTERNAL_PAGE_SCRAPE_DELAY_MS = 400;

const TURKISH_MONTHS: Record<string, number> = {
  ocak: 1,
  subat: 2,
  şubat: 2,
  mart: 3,
  nisan: 4,
  mayis: 5,
  mayıs: 5,
  haziran: 6,
  temmuz: 7,
  agustos: 8,
  ağustos: 8,
  eylul: 9,
  eylül: 9,
  ekim: 10,
  kasim: 11,
  kasım: 11,
  aralik: 12,
  aralık: 12,
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function normalizeLooseDateKey(raw: string): string | null {
  const trimmed = raw.trim();
  const iso = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const y = iso[1]!;
    const m = iso[2]!.padStart(2, "0");
    const d = iso[3]!.padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const dmyShort = trimmed.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2})$/);
  if (dmyShort) {
    const year = 2000 + Number(dmyShort[3]);
    return `${year}-${dmyShort[2]!.padStart(2, "0")}-${dmyShort[1]!.padStart(2, "0")}`;
  }
  const dmy = trimmed.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
  }
  return null;
}

function parseTurkishLongDate(raw: string): Date | null {
  const text = decodeHtmlEntities(raw)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const m = text.match(
    /^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$/u
  );
  if (!m) return null;

  const day = Number(m[1]);
  const monthName = m[2]!.toLocaleLowerCase("tr-TR");
  const year = Number(m[3]);
  let month = TURKISH_MONTHS[monthName];
  if (!month) {
    const abbrev = monthName.slice(0, 3);
    month =
      TURKISH_MONTHS[abbrev] ??
      Object.entries(TURKISH_MONTHS).find(([name]) => name.startsWith(abbrev))?.[1];
  }
  if (!month || !Number.isFinite(day) || !Number.isFinite(year)) return null;

  const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return parseDateKey(key);
}

function parseTurkishDateRange(raw: string): { start: Date; end: Date } | null {
  const text = decodeHtmlEntities(raw)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = text.split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;
  const end = parseTurkishLongDate(parts[1]!);
  if (!end) return null;
  let start = parseTurkishLongDate(parts[0]!);
  if (!start) {
    const shortStart = parts[0]!.match(
      /^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)$/u
    );
    if (!shortStart) return null;
    start = parseTurkishLongDate(
      `${shortStart[1]} ${shortStart[2]} ${end.getFullYear()}`
    );
  }
  if (!start || compareDates(start, end) > 0) return null;
  return { start, end };
}

function mapCurrencyCode(raw: string | null | undefined): VillaPeriodCurrency {
  const value = (raw ?? "tl").toLowerCase();
  if (value === "eur" || value === "euro" || value === "€") return "EUR";
  if (value === "usd" || value === "dolar" || value === "$") return "USD";
  if (value === "gbp" || value === "pound" || value === "£") return "GBP";
  return "TL";
}

function positiveInt(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
}

/** `46,200.00` (US), `46.200,00` (TR), `14.000` / `14,000` veya `46857,142857` → number */
function parseLocalizedMoney(raw: string): number {
  const s = raw.trim().replace(/\s/g, "");
  if (!s) return NaN;
  if (/\d\.\d{2}$/.test(s) && s.includes(",")) {
    return Number(s.replace(/,/g, ""));
  }
  // Binlik nokta, ondalık yok: 14.000 / 46.200
  if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    return Number(s.replace(/\./g, ""));
  }
  // Binlik virgül, ondalık yok: 14,000 / 20,000
  if (/^\d{1,3}(?:,\d{3})+$/.test(s)) {
    return Number(s.replace(/,/g, ""));
  }
  // Ondalık virgül: 46.200,00 veya 46857,1428571429
  if (/^\d{1,3}(?:\.\d{3})*,\d+$/.test(s)) {
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (/^\d+,\d+$/.test(s)) {
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (/\d,\d{2}$/.test(s)) {
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (s.includes(",") && !s.includes(".")) {
    return Number(s.replace(/,/g, ""));
  }
  return Number(s.replace(/,/g, ""));
}

function buildMappedPeriod(input: {
  sourceId: number;
  startDate: Date;
  endDate: Date;
  nightlyPrice: number;
  currency?: VillaPeriodCurrency;
  weeklyPrice?: number | null;
  minStayNights?: number | null;
  prepaymentRate?: number | null;
  commissionRate?: number | null;
  cleaningDayCount?: number | null;
  cleaningFee?: number | null;
  cleaningFeeCurrency?: VillaPeriodCurrency;
  damageDeposit?: number | null;
  damageDepositCurrency?: VillaPeriodCurrency;
  discount1Rate?: number | null;
}): MappedVillaPricePeriod {
  const nightlyPrice = positiveInt(input.nightlyPrice) ?? 0;
  const discount1Rate = positiveInt(input.discount1Rate);
  const preview = calculateDiscountAmounts(
    nightlyPrice,
    discount1Rate ?? 0,
    0,
    0
  );
  const currency = input.currency ?? "TL";
  const depositCurrency = input.damageDepositCurrency ?? currency;
  const cleaningCurrency = input.cleaningFeeCurrency ?? currency;
  const commissionRate = positiveInt(input.commissionRate);
  const nightlyPriceWithoutCommission =
    commissionRate != null
      ? deriveWithoutCommissionFromCommissioned(nightlyPrice, commissionRate)
      : null;

  return {
    sourceId: input.sourceId,
    startDate: startOfDay(input.startDate),
    endDate: startOfDay(input.endDate),
    availability: "available",
    nightlyPrice,
    nightlyPriceCurrency: currency,
    weeklyPrice:
      positiveInt(input.weeklyPrice) ?? deriveWeeklyFromNightly(nightlyPrice),
    prepaymentRate: positiveInt(input.prepaymentRate),
    commissionRate,
    nightlyPriceWithoutCommission,
    discountedNightlyPrice: preview.discountedNightlyPrice,
    minStayNights: positiveInt(input.minStayNights),
    cleaningDayCount: positiveInt(input.cleaningDayCount),
    cleaningFee: positiveInt(input.cleaningFee),
    cleaningFeeCurrency: cleaningCurrency,
    damageDeposit: positiveInt(input.damageDeposit),
    damageDepositCurrency: depositCurrency,
    petCleaningFee: null,
    petCleaningFeeCurrency: currency,
    petDamageDeposit: null,
    petDamageDepositCurrency: currency,
    underfloorHeatingFee: null,
    underfloorHeatingFeeCurrency: currency,
    extraBedFee: null,
    extraBedFeeCurrency: currency,
    poolHeatingPrivateFee: null,
    poolHeatingPrivateFeeCurrency: currency,
    poolHeatingIndoorFee: null,
    poolHeatingIndoorFeeCurrency: currency,
    poolHeatingKidsFee: null,
    poolHeatingKidsFeeCurrency: currency,
    discount1Rate,
    discount2Rate: null,
    extraDiscountAmount: null,
    weekendPrice: null,
    weekendDays: [],
    weekendMinStayNights: null,
    childFee02: null,
    childFee02Currency: currency,
    childFee03_09: null,
    childFee03_09Currency: currency,
  };
}

type PageTextFetcher = (
  url: string,
  options?: { method?: string; body?: string; referer?: string }
) => Promise<string>;

/** Playwright oturumu içinde takvim AJAX vb. için geçici override. */
let pageTextFetcher: PageTextFetcher | null = null;

async function withPageTextFetcher<T>(
  fetcher: PageTextFetcher,
  fn: () => Promise<T>
): Promise<T> {
  const previous = pageTextFetcher;
  pageTextFetcher = fetcher;
  try {
    return await fn();
  } finally {
    pageTextFetcher = previous;
  }
}

async function fetchText(
  url: string,
  options?: { method?: string; body?: string; referer?: string }
): Promise<string> {
  if (pageTextFetcher) {
    return pageTextFetcher(url, options);
  }

  const headers: Record<string, string> = {
    ...(FETCH_HEADERS as Record<string, string>),
  };
  if (options?.referer) headers.Referer = options.referer;
  if (options?.body) {
    headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8";
  }

  const response = await scrapeHttpFetch(url, {
    method: options?.method ?? "GET",
    headers,
    body: options?.body,
    cache: "no-store",
    redirect: "follow",
  });

  if (response.status === 429) {
    for (const waitMs of [2500, 5000, 8000, 15000, 30000, 60000]) {
      await sleep(waitMs);
      const retry = await scrapeHttpFetch(url, {
        method: options?.method ?? "GET",
        headers,
        body: options?.body,
        cache: "no-store",
        redirect: "follow",
      });
      if (retry.status !== 429) {
        if (!retry.ok) {
          throw new Error(`Sayfa alınamadı (${retry.status}): ${url}`);
        }
        return retry.text();
      }
    }
    throw new Error(`Sayfa alınamadı (429): ${url}`);
  }

  if (!response.ok) {
    throw new Error(`Sayfa alınamadı (${response.status}): ${url}`);
  }

  return response.text();
}

async function fetchJson(
  url: string,
  options?: { referer?: string }
): Promise<unknown> {
  const headers: Record<string, string> = {
    ...(FETCH_HEADERS as Record<string, string>),
    Accept: "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
  };
  if (options?.referer) headers.Referer = options.referer;

  const response = await scrapeHttpFetch(url, {
    method: "GET",
    headers,
    cache: "no-store",
    redirect: "follow",
  });

  if (!response.ok) {
    throw new Error(`JSON alınamadı (${response.status}): ${url}`);
  }

  return response.json() as Promise<unknown>;
}

function extractJsonScriptById(html: string, id: string): unknown | null {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = html.match(
    new RegExp(
      `<script[^>]*\\bid=["']${escaped}["'][^>]*>\\s*([\\s\\S]*?)\\s*</script>`,
      "i"
    )
  );
  if (!match?.[1]?.trim()) return null;
  try {
    return JSON.parse(match[1]!.trim());
  } catch {
    return null;
  }
}

function extractPageTitle(html: string): string | null {
  const og = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  );
  if (og?.[1]) return decodeHtmlEntities(og[1]).trim();
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  return title?.[1] ? decodeHtmlEntities(title[1]).trim() : null;
}

export type ScrapedVillaPeriodDefaults = {
  prepaymentRate: number | null;
  commissionRate: number | null;
  minStayNights: number | null;
  cleaningDayCount: number | null;
  cleaningFee: number | null;
  cleaningFeeCurrency: VillaPeriodCurrency;
  damageDeposit: number | null;
  damageDepositCurrency: VillaPeriodCurrency;
  extraBedFee: number | null;
  extraBedFeeCurrency: VillaPeriodCurrency;
  petCleaningFee: number | null;
  petCleaningFeeCurrency: VillaPeriodCurrency;
};

export type ScrapedVillaPeriodMeta = Partial<ScrapedVillaPeriodDefaults>;

function parsePercentRate(raw: string | null | undefined): number | null {
  if (!raw?.trim()) return null;
  const match = raw.match(/(\d{1,3})/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
  return Math.round(value);
}

function parseTurkishMoneyAmount(raw: string): number | null {
  const s = raw
    .trim()
    .replace(/\s/g, "")
    .replace(/[^\d.,]/g, "");
  if (!s) return null;
  if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    return Number(s.replace(/\./g, ""));
  }
  const parsed = parseLocalizedMoney(s);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed);
}

function parseCleaningDayThreshold(text: string): number | null {
  // "6 geceye kadar alınır" = 7. gecede alınmaz. Sistem nights < eşik kullanır.
  const upToMatch = text.match(/(\d+)\s*geceye\s+kadar/i);
  if (upToMatch?.[1]) {
    const nights = positiveInt(Number(upToMatch[1]));
    if (nights != null) return nights + 1;
  }

  const nightPatterns = [
    /(\d+)\s*gece\s*alt/i,
    /(\d+)\s*geceden\s+(?:daha\s+)?(?:az|k[ıi]sa)/i,
    /(\d+)\s*gece\s+ve\s+alt/i,
  ];
  for (const pattern of nightPatterns) {
    const match = text.match(pattern);
    const nights = match?.[1] ? positiveInt(Number(match[1])) : null;
    if (nights != null) return nights;
  }

  const weekMatch = text.match(
    /(\d+)\s*haftadan\s+(?:daha\s+)?(?:az|k[ıi]sa)/i
  );
  if (weekMatch?.[1]) {
    const weeks = positiveInt(Number(weekMatch[1]));
    if (weeks != null) return weeks * 7;
  }
  return null;
}

function parseCleaningFeeAmount(text: string): {
  amount: number | null;
  currency: VillaPeriodCurrency;
} {
  // "5 gece altı konaklamaya 3500 TL temizlik" veya
  // "7 gece altında ekstra 5000₺ kısa konaklama ücreti" — depozito tutarını yutma
  const shortStayFeeLabel =
    "(?:temizlik|k[ıi]sa\\s+konaklama)\\s*[üu]creti";
  const thresholdFee = text.match(
    new RegExp(
      `(?:gece\\s*alt[ıi]|geceden\\s+(?:daha\\s+)?(?:az|k[ıi]sa)|haftadan\\s+(?:daha\\s+)?(?:az|k[ıi]sa))[^.]{0,80}?(\\d[\\d.,\\s]*)\\s*(₺|TL|EUR|USD|GBP|€|\\$|£)[^.]{0,40}${shortStayFeeLabel}`,
      "i"
    )
  );
  if (thresholdFee?.[1]) {
    const amount = positiveInt(parseTurkishMoneyAmount(thresholdFee[1]));
    if (amount != null) {
      return {
        amount,
        currency: mapCurrencyCode(thresholdFee[2] ?? "TL"),
      };
    }
  }

  const patterns = [
    new RegExp(
      `(\\d[\\d.,\\s]*)\\s*(₺|TL|EUR|USD|GBP|€|\\$|£)\\s+${shortStayFeeLabel}\\s*al`,
      "i"
    ),
    new RegExp(
      `ekstra\\s+(\\d[\\d.,\\s]*)\\s*(₺|TL|EUR|USD|GBP|€|\\$|£)[^.]{0,40}${shortStayFeeLabel}`,
      "i"
    ),
    /(?:^|[^a-zı])temizlik\s*[üu]creti\s*[-–:]?\s*(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    const amount = positiveInt(parseTurkishMoneyAmount(match[1]));
    if (amount == null) continue;
    return {
      amount,
      currency: mapCurrencyCode(match[2] ?? "TL"),
    };
  }
  return { amount: null, currency: "TL" };
}

function extractLabeledMoneyFee(
  text: string,
  patterns: RegExp[]
): { amount: number | null; currency: VillaPeriodCurrency } {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    const amount = positiveInt(parseTurkishMoneyAmount(match[1]));
    if (amount == null || amount < 100) continue;
    return {
      amount,
      currency: mapCurrencyCode(match[2] ?? "TL"),
    };
  }
  return { amount: null, currency: "TL" };
}

function extractExtraBedFee(html: string): {
  amount: number | null;
  currency: VillaPeriodCurrency;
} {
  return extractLabeledMoneyFee(stripTags(html), [
    /ek\s*yatak[^0-9]{0,80}(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i,
    /(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)[^.]{0,40}ek\s*yatak/i,
  ]);
}

function extractPetCleaningFee(html: string): {
  amount: number | null;
  currency: VillaPeriodCurrency;
} {
  return extractLabeledMoneyFee(stripTags(html), [
    /evcil\s*hayvan[^0-9]{0,100}(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i,
    /(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)[^.]{0,50}evcil\s*hayvan/i,
  ]);
}

function parseCleaningRuleText(raw: string | null | undefined): {
  cleaningDayCount: number | null;
  cleaningFee: number | null;
  cleaningFeeCurrency: VillaPeriodCurrency;
} {
  const text = decodeHtmlEntities(raw ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) {
    return {
      cleaningDayCount: null,
      cleaningFee: null,
      cleaningFeeCurrency: "TL",
    };
  }

  const fee = parseCleaningFeeAmount(text);
  return {
    cleaningDayCount: parseCleaningDayThreshold(text),
    cleaningFee: fee.amount,
    cleaningFeeCurrency: fee.currency,
  };
}

function extractDamageDeposit(html: string): {
  amount: number | null;
  currency: VillaPeriodCurrency;
} {
  const structured = html.match(
    /hasar\s*depozito(?:su)?[\s\S]{0,180}?data-price=["'](\d+)["'][^>]*data-doviz=["']([^"']+)["']/i
  );
  if (structured?.[1]) {
    return {
      amount: positiveInt(Number(structured[1])),
      currency: mapCurrencyCode(structured[2]),
    };
  }

  const structuredAlt = html.match(
    /hasar\s*depozito(?:su)?[\s\S]{0,180}?data-doviz=["']([^"']+)["'][^>]*data-price=["'](\d+)["']/i
  );
  if (structuredAlt?.[2]) {
    return {
      amount: positiveInt(Number(structuredAlt[2])),
      currency: mapCurrencyCode(structuredAlt[1]),
    };
  }

  const text = stripTags(html);
  const titled = text.match(
    /hasar\s*depozito(?:su)?\s*[-–:]\s*(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i
  );
  if (titled?.[1]) {
    return {
      amount: positiveInt(parseTurkishMoneyAmount(titled[1])),
      currency: mapCurrencyCode(titled[2]),
    };
  }

  // Hepsivilla: "Hasar Depozitosu : Hasar, zayi... için girişte 5000 TL depozito"
  const giriste = text.match(
    /hasar\s*depozito(?:su)?[\s\S]{0,220}?giri[sş]te\s*(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i
  );
  if (giriste?.[1]) {
    return {
      amount: positiveInt(parseTurkishMoneyAmount(giriste[1])),
      currency: mapCurrencyCode(giriste[2]),
    };
  }

  const nearby = text.match(
    /hasar\s*depozito(?:su)?[\s\S]{0,220}?(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i
  );
  if (nearby?.[1]) {
    return {
      amount: positiveInt(parseTurkishMoneyAmount(nearby[1])),
      currency: mapCurrencyCode(nearby[2]),
    };
  }

  const before = text.match(
    /hasar\s*depozito(?:su)?[^0-9]{0,40}(\d[\d.\s]*)\s*(TL|EUR|USD|GBP|€|\$|£)?/i
  );
  if (before) {
    const amount = positiveInt(Number((before[1] ?? "").replace(/[.\s]/g, "")));
    return { amount, currency: mapCurrencyCode(before[2]) };
  }

  const after = text.match(
    /(\d[\d.\s]*)\s*(TL|EUR|USD|GBP|€|\$|£)\s+hasar\s*depozito(?:su)?/i
  );
  if (after) {
    const amount = positiveInt(Number((after[1] ?? "").replace(/[.\s]/g, "")));
    return { amount, currency: mapCurrencyCode(after[2]) };
  }

  // Heryervillam vb.: "Depozito: 7000 TL" (Hasar öneki yok; span'ler strip sonrası "7 000 TL")
  const plainLabeled = text.match(
    /\bdepozito(?:su)?\s*[-–:]\s*(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i
  );
  if (plainLabeled?.[1]) {
    const amount = positiveInt(parseTurkishMoneyAmount(plainLabeled[1]));
    if (amount != null && amount >= 500) {
      return {
        amount,
        currency: mapCurrencyCode(plainLabeled[2]),
      };
    }
  }

  const guvence = text.match(
    /g[üu]vence\s*(?:bedeli|depozito(?:su)?)?\s*[-–:]\s*(\d[\d.,\s]*)\s*(₺|TL|EUR|USD|GBP|€|\$|£)/i
  );
  if (guvence?.[1]) {
    const amount = positiveInt(parseTurkishMoneyAmount(guvence[1]));
    if (amount != null && amount >= 500) {
      return {
        amount,
        currency: mapCurrencyCode(guvence[2]),
      };
    }
  }

  return { amount: null, currency: "TL" };
}

function extractPrepaymentRate(html: string): number | null {
  const text = stripTags(html);

  // Villavakti vb.: "Rezervasyon için % 20 ön ödeme" — en güvenilir kaynak
  for (const match of text.matchAll(/%\s*(\d{1,3})\s*ön\s*ödeme/gi)) {
    const value = parsePercentRate(match[1] ?? null);
    if (value != null) return value;
  }

  for (const match of text.matchAll(
    /%\s*(\d{1,3})\s*lik.{0,40}ön\s*[öo]deme/gi
  )) {
    const value = parsePercentRate(match[1] ?? null);
    if (value != null) return value;
  }

  const patterns = [
    /kiralama\s+kaporas[ıi][^%]{0,40}%\s*(\d{1,3})/gi,
    /ön\s*ödeme(?:\s*oran[ıi])?[^%]{0,40}%\s*(\d{1,3})/gi,
    /on\s*odeme(?:\s*orani)?[^%]{0,40}%\s*(\d{1,3})/gi,
    /kapora[^%]{0,40}%\s*(\d{1,3})/gi,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const snippet = match[0] ?? "";
      // "ön ödemelerini ... Kalan % 80" girişte ödeme oranıdır, kapora değil
      if (/kalan/i.test(snippet)) continue;
      const value = parsePercentRate(match[1] ?? null);
      if (value != null) return value;
    }
  }
  return null;
}

function extractCommissionRate(html: string): number | null {
  const text = stripTags(html);
  const patterns = [
    /komisyon\s*oran[ıi]?[^%]{0,40}%\s*(\d{1,3})/i,
    /komisyon[^%]{0,30}%\s*(\d{1,3})/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = parsePercentRate(match?.[1] ?? null);
    if (value != null) return value;
  }
  return null;
}

function extractCleaningDefaults(html: string): {
  cleaningDayCount: number | null;
  cleaningFee: number | null;
  cleaningFeeCurrency: VillaPeriodCurrency;
} {
  const titleMatches = [
    ...html.matchAll(/\btitle=["']([^"']*temizlik[^"']*)["']/gi),
  ];
  for (const match of titleMatches) {
    const parsed = parseCleaningRuleText(match[1]);
    if (parsed.cleaningFee != null || parsed.cleaningDayCount != null) {
      return parsed;
    }
  }

  const text = stripTags(html);
  const fromBody = parseCleaningRuleText(text);
  if (fromBody.cleaningFee != null || fromBody.cleaningDayCount != null) {
    return fromBody;
  }

  return {
    cleaningDayCount: null,
    cleaningFee: null,
    cleaningFeeCurrency: "TL",
  };
}

function extractDefaultMinStayNights(html: string): number | null {
  const text = stripTags(html);
  const patterns = [
    /minimum\s*konaklama\s*s[üu]resi[^0-9]{0,40}(\d+)\s*gece/i,
    /min(?:imum|umum)?\s*konaklama\s*s[üu]resi[^0-9]{0,40}(\d+)\s*gece/i,
    /minimum\s*kiralama\s*s[üu]resi[^0-9]{0,40}(\d+)\s*gece/i,
    /minimum\s*kiralama[^0-9]{0,30}(\d+)\s*gece/i,
    /min(?:imum|umum)?\.?\s*(\d+)\s*gece\s*konaklama/i,
    /en\s+az\s+(\d+)\s*gece\s*konaklama/i,
    // elitvillam vb.: "Aylara göre 7 gecelik (haftalık) konaklama fiyatları"
    /(\d+)\s*gecelik\s*(?:\([^)]*haftal[ıi]k[^)]*\)|haftal[ıi]k)\s*konaklama/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = positiveInt(Number(match?.[1]));
    if (value != null) return value;
  }
  return null;
}

/** Elitvillam haftalık fiyat modelinde min gece genelde 7'dir. */
function extractElitvillamMinStayNights(html: string): number {
  return extractDefaultMinStayNights(html) ?? 7;
}

export function extractScrapedPeriodDefaults(html: string): ScrapedVillaPeriodDefaults {
  const deposit = extractDamageDeposit(html);
  const cleaning = extractCleaningDefaults(html);
  const extraBed = extractExtraBedFee(html);
  const petCleaning = extractPetCleaningFee(html);
  return {
    prepaymentRate: extractPrepaymentRate(html),
    commissionRate: extractCommissionRate(html),
    minStayNights: extractDefaultMinStayNights(html),
    cleaningDayCount: cleaning.cleaningDayCount,
    cleaningFee: cleaning.cleaningFee,
    cleaningFeeCurrency: cleaning.cleaningFeeCurrency,
    damageDeposit: deposit.amount,
    damageDepositCurrency: deposit.currency,
    extraBedFee: extraBed.amount,
    extraBedFeeCurrency: extraBed.currency,
    petCleaningFee: petCleaning.amount,
    petCleaningFeeCurrency: petCleaning.currency,
  };
}

function recomputeWithoutCommission(period: MappedVillaPricePeriod) {
  if (period.commissionRate == null) {
    period.nightlyPriceWithoutCommission = null;
    return;
  }
  period.nightlyPriceWithoutCommission = deriveWithoutCommissionFromCommissioned(
    period.nightlyPrice,
    period.commissionRate
  );
}

function applyMetaToPeriod(
  period: MappedVillaPricePeriod,
  meta: ScrapedVillaPeriodMeta,
  defaults: ScrapedVillaPeriodDefaults
) {
  if (period.prepaymentRate == null) {
    period.prepaymentRate =
      meta.prepaymentRate ?? defaults.prepaymentRate ?? null;
  }
  if (period.commissionRate == null) {
    period.commissionRate =
      meta.commissionRate ?? defaults.commissionRate ?? null;
  }
  if (period.minStayNights == null) {
    period.minStayNights =
      meta.minStayNights ?? defaults.minStayNights ?? null;
  }
  if (period.cleaningDayCount == null) {
    period.cleaningDayCount =
      meta.cleaningDayCount ?? defaults.cleaningDayCount ?? null;
  }
  if (period.cleaningFee == null) {
    period.cleaningFee = meta.cleaningFee ?? defaults.cleaningFee ?? null;
    if (period.cleaningFee != null) {
      period.cleaningFeeCurrency =
        meta.cleaningFeeCurrency ?? defaults.cleaningFeeCurrency;
    }
  }
  if (period.damageDeposit == null) {
    period.damageDeposit =
      meta.damageDeposit ?? defaults.damageDeposit ?? null;
    if (period.damageDeposit != null) {
      period.damageDepositCurrency =
        meta.damageDepositCurrency ?? defaults.damageDepositCurrency;
    }
  }
  if (period.extraBedFee == null) {
    period.extraBedFee = meta.extraBedFee ?? defaults.extraBedFee ?? null;
    if (period.extraBedFee != null) {
      period.extraBedFeeCurrency =
        meta.extraBedFeeCurrency ?? defaults.extraBedFeeCurrency;
    }
  }
  if (period.petCleaningFee == null) {
    period.petCleaningFee =
      meta.petCleaningFee ?? defaults.petCleaningFee ?? null;
    if (period.petCleaningFee != null) {
      period.petCleaningFeeCurrency =
        meta.petCleaningFeeCurrency ?? defaults.petCleaningFeeCurrency;
    }
  }
  recomputeWithoutCommission(period);
  const rates = fillMissingVillaPeriodPaymentRates(period);
  period.prepaymentRate = rates.prepaymentRate;
  period.commissionRate = rates.commissionRate;
  recomputeWithoutCommission(period);
}

export function finalizeScrapedPeriods(
  periods: MappedVillaPricePeriod[],
  html: string
): MappedVillaPricePeriod[] {
  const defaults = extractScrapedPeriodDefaults(html);
  return periods.map((period) => {
    const next = { ...period };
    applyMetaToPeriod(next, {}, defaults);
    return next;
  });
}

function finalizeScrapedPage(page: ScrapedVillaPage, html: string): ScrapedVillaPage {
  return {
    ...page,
    periods: finalizeScrapedPeriods(page.periods, html),
  };
}

function modeValue<T>(values: Array<T | null | undefined>): T | null {
  const counts = new Map<T, number>();
  for (const value of values) {
    if (value == null) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: T | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

export function applyPeriodMetaFallback(
  periods: MappedVillaPricePeriod[],
  fallback: ScrapedVillaPeriodMeta
) {
  const defaults: ScrapedVillaPeriodDefaults = {
    prepaymentRate: fallback.prepaymentRate ?? null,
    commissionRate: fallback.commissionRate ?? null,
    minStayNights: fallback.minStayNights ?? null,
    cleaningDayCount: fallback.cleaningDayCount ?? null,
    cleaningFee: fallback.cleaningFee ?? null,
    cleaningFeeCurrency: fallback.cleaningFeeCurrency ?? "TL",
    damageDeposit: fallback.damageDeposit ?? null,
    damageDepositCurrency: fallback.damageDepositCurrency ?? "TL",
    extraBedFee: fallback.extraBedFee ?? null,
    extraBedFeeCurrency: fallback.extraBedFeeCurrency ?? "TL",
    petCleaningFee: fallback.petCleaningFee ?? null,
    petCleaningFeeCurrency: fallback.petCleaningFeeCurrency ?? "TL",
  };
  for (const period of periods) {
    applyMetaToPeriod(period, {}, defaults);
  }
}

export function buildPeriodMetaFallbackFromPeriods(
  periods: Array<{
    prepaymentRate: number | null;
    commissionRate: number | null;
    minStayNights?: number | null;
    cleaningDayCount: number | null;
    cleaningFee: number | null;
    cleaningFeeCurrency: VillaPeriodCurrency;
    damageDeposit: number | null;
    damageDepositCurrency: VillaPeriodCurrency;
    extraBedFee?: number | null;
    extraBedFeeCurrency?: VillaPeriodCurrency;
    petCleaningFee?: number | null;
    petCleaningFeeCurrency?: VillaPeriodCurrency;
  }>
): ScrapedVillaPeriodMeta {
  if (periods.length === 0) return {};
  return {
    prepaymentRate: modeValue(periods.map((period) => period.prepaymentRate)),
    commissionRate: modeValue(periods.map((period) => period.commissionRate)),
    minStayNights: modeValue(
      periods.map((period) => period.minStayNights ?? null)
    ),
    cleaningDayCount: modeValue(periods.map((period) => period.cleaningDayCount)),
    cleaningFee: modeValue(periods.map((period) => period.cleaningFee)),
    cleaningFeeCurrency:
      modeValue(periods.map((period) => period.cleaningFeeCurrency)) ?? "TL",
    damageDeposit: modeValue(periods.map((period) => period.damageDeposit)),
    damageDepositCurrency:
      modeValue(periods.map((period) => period.damageDepositCurrency)) ?? "TL",
    extraBedFee: modeValue(periods.map((period) => period.extraBedFee ?? null)),
    extraBedFeeCurrency:
      modeValue(periods.map((period) => period.extraBedFeeCurrency ?? null)) ??
      "TL",
    petCleaningFee: modeValue(
      periods.map((period) => period.petCleaningFee ?? null)
    ),
    petCleaningFeeCurrency:
      modeValue(
        periods.map((period) => period.petCleaningFeeCurrency ?? null)
      ) ?? "TL",
  };
}

/** Boceksoft / dalvillalari dönem listesi (data-year + data-price). */
export function parseBoceksoftPeriodList(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const liRe =
    /<li\b[^>]*\bdata-year=["'][^"']+["'][^>]*>([\s\S]*?)<\/li>/gi;
  let match: RegExpExecArray | null;
  let sourceId = 1;

  while ((match = liRe.exec(html)) !== null) {
    const block = match[1] ?? "";
    const strong = block.match(/<strong>([\s\S]*?)<\/strong>/i);
    if (!strong?.[1]) continue;
    const rangeText = stripTags(strong[1]);
    // Para birimi seçicisi / başlık strong'larını atla
    if (!/\d{4}/.test(rangeText) || !/-/.test(rangeText)) continue;

    const range = parseTurkishDateRange(rangeText);
    if (!range) continue;

    const nightlyMatch = block.match(
      /data-t-show-price=["'][^"']*(?:g[uü]nl[uü]k|gecelik)[^"']*["'][^>]*data-doviz=["']([^"']+)["'][^>]*data-price=["']([^"']+)["']/i
    );
    const nightlyAlt = block.match(
      /data-label=["']Gecelik["'][^>]*data-doviz=["']([^"']+)["'][^>]*data-price=["']([^"']+)["']/i
    );
    const priceHit = nightlyMatch ?? nightlyAlt;
    if (!priceHit) continue;

    const currency = mapCurrencyCode(priceHit[1]);
    const nightlyPrice = Math.round(parseLocalizedMoney(priceHit[2] ?? ""));
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    const weeklyMatch = block.match(
      /data-(?:t-show-price|label)=["'][^"']*Haftal[^"']*["'][^>]*data-price=["']([^"']+)["']/i
    );
    const weeklyPrice = weeklyMatch
      ? Math.round(parseLocalizedMoney(weeklyMatch[1] ?? ""))
      : null;
    const minStayMatch = block.match(/Minimum\s+Kiralama:\s*(\d+)\s*Gece/i);
    const cleaningMeta = parseCleaningRuleText(
      block.match(/\btitle=["']([^"']+)["']/i)?.[1]
    );

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency,
        weeklyPrice: weeklyPrice && weeklyPrice > 0 ? weeklyPrice : null,
        minStayNights: minStayMatch ? Number(minStayMatch[1]) : null,
        cleaningDayCount: cleaningMeta.cleaningDayCount,
        cleaningFee: cleaningMeta.cleaningFee,
        cleaningFeeCurrency: cleaningMeta.cleaningFeeCurrency,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/**
 * kiralikvilladatatil / Villa API ailesi: PriceList boş olsa da sayfadaki
 * «Haftalık Fiyatlar» satırları (1 Nisan - 30 Nisan 2027 10.000 ₺ / Gecelik).
 */
export function parseHtmlSeasonalNightlyPrices(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const text = stripTags(html);
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;
  const re =
    /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+(?:\s+\d{4})?)\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s+([\d][\d.\s,]*)\s*(₺|TL|€|EUR|\$|USD|£|GBP)\s*\/\s*Gecelik(?:\s+([\d][\d.\s,]*)\s*(?:₺|TL|€|EUR|\$|USD|£|GBP)\s*\/\s*Haftal[ıi]k)?/giu;

  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const range = parseTurkishDateRange(`${match[1]} - ${match[2]}`);
    if (!range) continue;
    const nightlyPrice = parseTurkishMoneyAmount(match[3] ?? "");
    if (!nightlyPrice || nightlyPrice <= 0) continue;
    const weeklyPrice = match[5]
      ? parseTurkishMoneyAmount(match[5])
      : null;
    const currency = mapCurrencyCode(match[4]);
    const nearby = text.slice(match.index, match.index + match[0].length + 90);
    const minStayMatch =
      nearby.match(/Minimum\s+(\d+)\s*gece/i) ??
      nearby.match(/En\s+az\s+(\d+)\s*gece/i);
    const key = `${toDateKey(range.start)}_${toDateKey(range.end)}_${nightlyPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency,
        weeklyPrice: weeklyPrice && weeklyPrice > 0 ? weeklyPrice : null,
        minStayNights: minStayMatch ? Number(minStayMatch[1]) : null,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/**
 * Boceksoft detay (kiralikvilladatatil vb.): `.price-range-hover` satırları —
 * tarih aralığı + data-label="Gecelik" / "Haftalık".
 */
export function parseBoceksoftPriceRangeRows(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  const chunks = html.split(
    /<div[^>]*class=["'][^"']*\bprice-range-hover\b[^"']*["'][^>]*>/i
  );

  for (let i = 1; i < chunks.length; i++) {
    const block = (chunks[i] ?? "").slice(0, 4000);
    const text = stripTags(block);
    const rangeMatch = text.match(
      /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})/u
    );
    if (!rangeMatch) continue;
    const range = parseTurkishDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;

    const nightlyTag =
      block.match(
        /<[^>]+data-(?:t-show-price|label)=["'][^"']*(?:g[uü]nl[uü]k|Gecelik)[^"']*["'][^>]*>/i
      )?.[0] ??
      block.match(/<[^>]+data-price=["'][^"']+["'][^>]*>/i)?.[0];
    if (!nightlyTag) continue;

    const currency = mapCurrencyCode(
      nightlyTag.match(/data-doviz=["']([^"']+)["']/i)?.[1]
    );
    const priceRaw = nightlyTag.match(/data-price=["']([^"']+)["']/i)?.[1];
    if (!priceRaw) continue;
    const nightlyPrice = Math.round(parseLocalizedMoney(priceRaw));
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    const weeklyMatch = block.match(
      /data-(?:t-show-price|label)=["'][^"']*Haftal[^"']*["'][^>]*data-price=["']([^"']+)["']/i
    );
    const weeklyRaw = weeklyMatch
      ? Math.round(parseLocalizedMoney(weeklyMatch[1]!))
      : null;

    const minStayMatch =
      text.match(/En\s+az\s+(\d+)\s*Gece/i) ??
      text.match(/Minimum\s+Kiralama:\s*(\d+)\s*Gece/i);

    const key = `${toDateKey(range.start)}_${toDateKey(range.end)}_${nightlyPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency,
        weeklyPrice: weeklyRaw && weeklyRaw > 0 ? weeklyRaw : null,
        minStayNights: minStayMatch ? Number(minStayMatch[1]) : null,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/**
 * Boceksoft / birebirvilla `#priceTable` (veya tblbrs satırları):
 * başlangıç | bitiş | gecelik (opsiyonel &lt;del&gt; liste + &lt;span&gt; indirimli).
 * Min. kiralama bir sonraki colspan satırında gelir.
 */
export function parseBoceksoftPriceTable(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  // colspan'lu "Minimum Kiralama" satırlarını alma; hücreler </tr> aşmasın.
  const rowRe =
    /<tr\b[^>]*>\s*<td\b(?![^>]*\bcolspan=)[^>]*class=["'][^"']*\btblbrs\b[^"']*["'][^>]*>((?:(?!<\/td>|<\/tr>)[\s\S])*)<\/td>\s*<td\b(?![^>]*\bcolspan=)[^>]*>((?:(?!<\/td>|<\/tr>)[\s\S])*)<\/td>\s*<td\b(?![^>]*\bcolspan=)[^>]*class=["'][^"']*\btblbr\b[^"']*["'][^>]*>((?:(?!<\/td>|<\/tr>)[\s\S])*)<\/td>/gi;

  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(html)) !== null) {
    const startText = stripTags(decodeHtmlEntities(match[1] ?? ""))
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const endText = stripTags(decodeHtmlEntities(match[2] ?? ""))
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!/\d{4}/.test(startText) || /Minimum\s+Kiralama/i.test(startText)) {
      continue;
    }

    const range = parseTurkishDateRange(`${startText} - ${endText}`);
    if (!range) continue;

    const priceCell = match[3] ?? "";
    const delRaw = priceCell.match(
      /<del\b[^>]*data-price=["']([^"']+)["']/i
    )?.[1];
    const saleTag =
      priceCell.match(
        /<(?:span|strong|b)\b[^>]*data-(?:t-show-price|label)=["'][^"']*(?:g[uü]nl[uü]k|Gecelik)[^"']*["'][^>]*data-price=["']([^"']+)["'][^>]*>/i
      ) ??
      priceCell.match(
        /<(?:span|strong|b)\b[^>]*data-price=["']([^"']+)["'][^>]*>/i
      );
    const plainPriceRaw = priceCell.match(/data-price=["']([^"']+)["']/i)?.[1];

    const listPrice = delRaw
      ? Math.round(parseLocalizedMoney(delRaw))
      : null;
    const salePrice = saleTag?.[1]
      ? Math.round(parseLocalizedMoney(saleTag[1]))
      : plainPriceRaw
        ? Math.round(parseLocalizedMoney(plainPriceRaw))
        : null;

    if (salePrice == null || !Number.isFinite(salePrice) || salePrice <= 0) {
      continue;
    }

    let nightlyPrice = salePrice;
    let discount1Rate: number | null = null;
    if (
      listPrice != null &&
      Number.isFinite(listPrice) &&
      listPrice > salePrice
    ) {
      nightlyPrice = listPrice;
      const computed = Math.round((1 - salePrice / listPrice) * 100);
      const preview = calculateDiscountAmounts(listPrice, computed, 0, 0);
      discount1Rate =
        preview.discountedNightlyPrice === salePrice
          ? computed
          : Math.max(1, Math.min(99, computed));
      // Yuvarlama kayması: oran tutmazsa ekstra tutarı buildMappedPeriod taşımaz;
      // en yakın yüzdeyi kullan (çoğu Boceksoft satırı tam %10/%15).
      if (preview.discountedNightlyPrice !== salePrice) {
        let bestRate = computed;
        let bestDiff = Math.abs(preview.discountedNightlyPrice - salePrice);
        for (const rate of [computed - 1, computed + 1, computed]) {
          if (rate < 1 || rate > 99) continue;
          const p = calculateDiscountAmounts(listPrice, rate, 0, 0);
          const diff = Math.abs(p.discountedNightlyPrice - salePrice);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestRate = rate;
          }
        }
        discount1Rate = bestRate;
      }
    }

    const currencyTag =
      priceCell.match(/data-doviz=["']([^"']+)["']/i)?.[1] ?? "tl";
    const currency = mapCurrencyCode(currencyTag);

    const after = html.slice(
      match.index + match[0].length,
      match.index + match[0].length + 500
    );
    const minStayMatch = after.match(
      /Minimum\s+Kiralama\s*:\s*(\d+)\s*Gece/i
    );

    const key = `${toDateKey(range.start)}_${toDateKey(range.end)}_${nightlyPrice}_${discount1Rate ?? 0}`;
    if (seen.has(key)) continue;
    seen.add(key);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency,
        minStayNights: minStayMatch ? Number(minStayMatch[1]) : null,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? currency,
        discount1Rate,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function extractBoceksoftCalendarMeta(html: string): {
  villaId: string | null;
  doviz: string;
} {
  const cal =
    html.match(
      /<div[^>]+id=["']calendar["'][^>]*data-id=["']([^"']+)["'][^>]*>/i
    ) ??
    html.match(/\bid=["']calendar["'][^>]*\bdata-id=["']([^"']+)["']/i) ??
    html.match(
      /id=["']fake-calendar["'][^>]*\bdata-id=["'](\d+)["']/i
    ) ??
    html.match(
      /\bdata-id=["'](\d+)["'][^>]*\bid=["']fake-calendar["']/i
    );
  const doviz =
    html.match(/id=["']calendar["'][^>]*data-doviz=["']([^"']+)["']/i)?.[1] ??
    html.match(/fake-calendar[^>]*\bdata-doviz=["']([^"']+)["']/i)?.[1] ??
    "tl";
  return { villaId: cal?.[1] ?? null, doviz };
}

function parseCsvDateKeys(chunk: string): string[] {
  if (!chunk.trim()) return [];
  const keys: string[] = [];
  for (const part of chunk.split(",")) {
    const key = normalizeLooseDateKey(part);
    if (key) keys.push(key);
  }
  return keys;
}

/**
 * Boceksoft POST /ajax/villatarih yanıtı:
 * giris##cikis##dolu##Rgiris##Rcikis##bekleyen##saatler##activedays##fiyatTarih##fiyat##...
 */
export function parseBoceksoftVillatarihResponse(
  body: string
): Map<string, VillaDayOccupancy> {
  const parts = body.split("##");
  const map = new Map<string, VillaDayOccupancy>();

  const mark = (keys: string[], status: VillaDayOccupancy) => {
    for (const key of keys) {
      if (status === "OPTION" && map.get(key) === "BOOKED") continue;
      if (status === "BOOKED") map.set(key, "BOOKED");
      else if (!map.has(key) || map.get(key) !== "BOOKED") map.set(key, status);
    }
  };

  // Check-in gecesi + ara dolu geceler BOOKED; çıkış sabahı boş bırakılır.
  mark(parseCsvDateKeys(parts[0] ?? ""), "BOOKED");
  mark(parseCsvDateKeys(parts[2] ?? ""), "BOOKED");
  mark(parseCsvDateKeys(parts[5] ?? ""), "OPTION");

  return map;
}

/** Günlük fiyat listesinden ardışık aynı fiyatları periyoda birleştir (yedek). */
export function collapseDailyPricesToPeriods(
  dateKeys: string[],
  prices: number[],
  currency: VillaPeriodCurrency = "TL"
): MappedVillaPricePeriod[] {
  if (dateKeys.length === 0 || dateKeys.length !== prices.length) return [];

  const periods: MappedVillaPricePeriod[] = [];
  let runStart = 0;

  const flush = (endIdx: number) => {
    const price = prices[runStart]!;
    if (!price || price <= 0) return;
    periods.push(
      buildMappedPeriod({
        sourceId: periods.length + 1,
        startDate: parseDateKey(dateKeys[runStart]!),
        endDate: parseDateKey(dateKeys[endIdx]!),
        nightlyPrice: price,
        currency,
      })
    );
  };

  for (let i = 1; i < dateKeys.length; i++) {
    const prev = parseDateKey(dateKeys[i - 1]!);
    const cur = parseDateKey(dateKeys[i]!);
    const expectedNext = new Date(prev);
    expectedNext.setDate(expectedNext.getDate() + 1);
    const contiguous =
      toDateKey(expectedNext) === toDateKey(cur) && prices[i] === prices[runStart];
    if (!contiguous) {
      flush(i - 1);
      runStart = i;
    }
  }
  flush(dateKeys.length - 1);
  return periods;
}

function parseNextDataJson(html: string): unknown | null {
  const marker = '<script id="__NEXT_DATA__" type="application/json">';
  const start = html.indexOf(marker);
  if (start === -1) return null;
  const jsonStart = start + marker.length;
  const jsonEnd = html.indexOf("</script>", jsonStart);
  if (jsonEnd === -1) return null;
  try {
    return JSON.parse(html.slice(jsonStart, jsonEnd));
  } catch {
    return null;
  }
}

function deepFindArrays(
  root: unknown,
  predicate: (items: unknown[]) => boolean,
  limit = 8
): unknown[][] {
  const found: unknown[][] = [];
  const seen = new Set<unknown>();

  const walk = (node: unknown, depth: number) => {
    if (found.length >= limit || node == null || depth > 12) return;
    if (typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      if (node.length > 0 && predicate(node)) found.push(node);
      for (const item of node) walk(item, depth + 1);
      return;
    }

    for (const value of Object.values(node as Record<string, unknown>)) {
      walk(value, depth + 1);
    }
  };

  walk(root, 0);
  return found;
}

function looksLikePeriodItem(item: unknown): boolean {
  if (!item || typeof item !== "object") return false;
  const o = item as Record<string, unknown>;
  const hasStart =
    typeof o.periodStart === "string" ||
    typeof o.startDate === "string" ||
    typeof o.start === "string" ||
    typeof o.beginDate === "string";
  const hasEnd =
    typeof o.periodEnd === "string" ||
    typeof o.endDate === "string" ||
    typeof o.end === "string" ||
    typeof o.finishDate === "string";
  const priceRaw =
    o.price ?? o.nightlyPrice ?? o.gunlukFiyat ?? o.gecelikFiyat ?? o.amount;
  const hasPrice =
    typeof priceRaw === "number" ||
    (typeof priceRaw === "string" && /\d/.test(priceRaw));
  return hasStart && hasEnd && hasPrice;
}

function looksLikeBookingItem(item: unknown): boolean {
  if (!item || typeof item !== "object") return false;
  const o = item as Record<string, unknown>;
  const hasIn =
    typeof o.checkIn === "string" ||
    typeof o.startDate === "string" ||
    typeof o.giris === "string" ||
    typeof o.from === "string";
  const hasOut =
    typeof o.checkOut === "string" ||
    typeof o.endDate === "string" ||
    typeof o.cikis === "string" ||
    typeof o.to === "string";
  return hasIn && hasOut;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const n = Number(value.replace(/[^\d.]/g, ""));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

function parseIsoLikeDate(value: string): Date | null {
  const key = normalizeLooseDateKey(value.slice(0, 10));
  if (key) return parseDateKey(key);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return startOfDay(d);
}

export function parseNextDataPeriodsAndOccupancy(html: string): {
  periods: MappedVillaPricePeriod[];
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
} | null {
  const data = parseNextDataJson(html);
  if (!data) return null;

  const periodArrays = deepFindArrays(data, (items) =>
    looksLikePeriodItem(items[0])
  );
  const bookingArrays = deepFindArrays(data, (items) =>
    looksLikeBookingItem(items[0])
  );

  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;
  for (const arr of periodArrays) {
    for (const raw of arr) {
      if (!looksLikePeriodItem(raw)) continue;
      const o = raw as Record<string, unknown>;
      const startRaw = pickString(o, [
        "periodStart",
        "startDate",
        "start",
        "beginDate",
      ]);
      const endRaw = pickString(o, [
        "periodEnd",
        "endDate",
        "end",
        "finishDate",
      ]);
      const price = pickNumber(o, [
        "price",
        "nightlyPrice",
        "gunlukFiyat",
        "gecelikFiyat",
        "amount",
      ]);
      if (!startRaw || !endRaw || !price) continue;
      const startDate = parseIsoLikeDate(startRaw);
      const endDate = parseIsoLikeDate(endRaw);
      if (!startDate || !endDate || compareDates(startDate, endDate) > 0) continue;
      periods.push(
        buildMappedPeriod({
          sourceId: sourceId++,
          startDate,
          endDate,
          nightlyPrice: price,
          minStayNights: pickNumber(o, [
            "minStayNights",
            "minimumStay",
            "minimumKonaklamaSuresi",
            "minNight",
          ]),
        })
      );
    }
    if (periods.length > 0) break;
  }

  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  for (const arr of bookingArrays) {
    for (const raw of arr) {
      if (!looksLikeBookingItem(raw)) continue;
      const o = raw as Record<string, unknown>;
      const checkIn = pickString(o, ["checkIn", "startDate", "giris", "from"]);
      const checkOut = pickString(o, ["checkOut", "endDate", "cikis", "to"]);
      if (!checkIn || !checkOut) continue;
      const start = parseIsoLikeDate(checkIn);
      const end = parseIsoLikeDate(checkOut);
      if (!start || !end) continue;
      const cursor = new Date(start);
      while (compareDates(cursor, end) < 0) {
        occupancyByDateKey.set(toDateKey(cursor), "BOOKED");
        cursor.setDate(cursor.getDate() + 1);
      }
    }
    if (occupancyByDateKey.size > 0) break;
  }

  if (periods.length === 0 && occupancyByDateKey.size === 0) return null;
  return {
    periods: periods.sort((a, b) => compareDates(a.startDate, b.startDate)),
    occupancyByDateKey,
  };
}

/**
 * Heryervillam: `.fiyat-tablosu` satırlarından haftalık fiyat → gecelik,
 * `#rezervasyon` ay takvimlerinden müsaitlik (Rezerve / Müsait).
 */
export function parseHeryervillamPeriods(
  html: string
): MappedVillaPricePeriod[] {
  const deposit = extractDamageDeposit(html);
  const sectionMatch = html.match(
    /<div[^>]*class=["'][^"']*fiyat-tablosu[^"']*["'][^>]*>([\s\S]*?)(?:<div[^>]*id=["']rezervasyon["']|<\/aside>|<section|$)/i
  );
  const section = sectionMatch?.[1] ?? html;
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(section)) !== null) {
    const row = rowMatch[1] ?? "";
    if (/<th\b/i.test(row)) continue;
    const text = stripTags(row);
    const rangeMatch = text.match(
      /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})/u
    );
    if (!rangeMatch) continue;

    const range = parseTurkishDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;

    const priceMatch = text.match(
      /(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?|\d+)\s*(?:TL|₺)/i
    );
    if (!priceMatch) continue;
    const weeklyPrice = parseLocalizedMoney(priceMatch[1]!);
    if (!Number.isFinite(weeklyPrice) || weeklyPrice <= 0) continue;

    const nightlyPrice = deriveNightlyFromWeekly(weeklyPrice);
    if (nightlyPrice <= 0) continue;

    const minStayMatch = text.match(
      /Minimum(?:\s*Kiralama)?\s*:?\s*(\d+)\s*Gece/i
    );
    const minStayNights = minStayMatch
      ? Number(minStayMatch[1])
      : null;

    const key = `${toDateKey(range.start)}_${toDateKey(range.end)}_${nightlyPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        weeklyPrice,
        currency: "TL",
        minStayNights,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/** `2026-007-13` veya `2026-08-04` → `2026-07-13` / `2026-08-04` */
function normalizeHeryervillamDateKey(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})-(\d{1,3})-(\d{1,2})$/);
  if (!m) return normalizeLooseDateKey(raw);
  const y = m[1]!;
  const monthNum = Number(m[2]);
  const dayNum = Number(m[3]);
  if (
    !Number.isFinite(monthNum) ||
    !Number.isFinite(dayNum) ||
    monthNum < 1 ||
    monthNum > 12 ||
    dayNum < 1 ||
    dayNum > 31
  ) {
    return null;
  }
  return `${y}-${String(monthNum).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
}

export function parseHeryervillamOccupancy(
  html: string
): Map<string, VillaDayOccupancy> {
  const occupancy = new Map<string, VillaDayOccupancy>();
  const monthTables = [
    ...html.matchAll(
      /<th[^>]*colspan=["']7["'][^>]*>\s*([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})\s*<\/th>([\s\S]*?)<\/table>/giu
    ),
  ];

  for (const match of monthTables) {
    const monthName = match[1]!.toLocaleLowerCase("tr-TR");
    const year = Number(match[2]);
    const month = TURKISH_MONTHS[monthName];
    const body = match[3] ?? "";
    if (!month || !Number.isFinite(year)) continue;

    const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(body)) !== null) {
      const cell = cellMatch[1] ?? "";
      if (!cell.trim()) continue;

      const dataDate = cell.match(/data-date=["']([^"']+)["']/i)?.[1];
      const dayNumMatch =
        cell.match(/>(\d{1,2})<\/a>/i) ?? cell.match(/>(\d{1,2})</);
      const dayNum = dayNumMatch ? Number(dayNumMatch[1]) : NaN;

      let dateKey: string | null = null;
      if (dataDate) {
        dateKey = normalizeHeryervillamDateKey(dataDate);
      } else if (Number.isFinite(dayNum) && dayNum >= 1 && dayNum <= 31) {
        dateKey = `${year}-${String(month).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
      }
      if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;

      const title = (
        cell.match(/title=["']([^"']+)["']/i)?.[1] ?? ""
      ).toLocaleLowerCase("tr-TR");
      const isActive = /\bclass=["'][^"']*\bactive\b/i.test(cell);

      if (
        title.includes("rezerve") ||
        title.includes("dolu") ||
        (isActive && !title.includes("müsait") && !title.includes("musait"))
      ) {
        occupancy.set(dateKey, "BOOKED");
      } else if (
        title.includes("müsait") ||
        title.includes("musait") ||
        title.includes("başlangıç") ||
        title.includes("baslangic") ||
        title.includes("bitiş") ||
        title.includes("bitis")
      ) {
        if (!occupancy.has(dateKey)) occupancy.set(dateKey, "EMPTY");
      }
    }
  }

  return occupancy;
}

function looksLikeHeryervillam(pageUrl: string, html: string): boolean {
  const host = normalizeHost(new URL(pageUrl).hostname);
  if (host.includes("heryervillam")) return true;
  return (
    html.includes("/villa/takvim_ajax.php") && html.includes("fiyat-tablosu")
  );
}

export function scrapeHeryervillamFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeHeryervillam(pageUrl, html)) return null;

  const periods = parseHeryervillamPeriods(html);
  const occupancyByDateKey = parseHeryervillamOccupancy(html);

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push(
        "Heryervillam takvimi okundu ancak fiyat tablosu bulunamadı"
      );
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Heryervillam fiyatları alındı; müsaitlik takvimi HTML'de bulunamadı"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "heryervillam",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

/** Genel HTML: Türkçe tarih aralığı + data-price="..." (gecelik). */
export function parseGenericHtmlPeriods(html: string): MappedVillaPricePeriod[] {
  const deposit = extractDamageDeposit(html);
  const bocek = parseBoceksoftPeriodList(html, deposit);
  if (bocek.length > 0) return bocek;
  const priceTable = parseBoceksoftPriceTable(html, deposit);
  if (priceTable.length > 0) return priceTable;

  const periods: MappedVillaPricePeriod[] = [];
  const blockRe =
    /(?:<li|<div|<tr)[^>]*>[\s\S]{0,800}?data-price=["'](\d+)["'][\s\S]{0,800}?(?:<\/li>|<\/div>|<\/tr>)/gi;
  let match: RegExpExecArray | null;
  let sourceId = 1;

  while ((match = blockRe.exec(html)) !== null) {
    const block = match[0] ?? "";
    const price = Number(match[1]);
    if (!price) continue;
    const text = stripTags(block);
    const rangeMatch = text.match(
      /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})/u
    );
    if (!rangeMatch) continue;
    const range = parseTurkishDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice: price,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  if (periods.length === 0) {
    return parseHtmlSeasonalNightlyPrices(html, deposit);
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function originFromUrl(pageUrl: string): string {
  const parsed = new URL(pageUrl);
  return `${parsed.protocol}//${parsed.host}`;
}

function looksLikeKvtPricing(pageUrl: string, html: string): boolean {
  const host = normalizeHost(new URL(pageUrl).hostname);
  if (host.includes("risusvillatatili")) return true;
  return html.includes("pricing-item") && html.includes("fake-calendar");
}

function extractKvtCalendarMeta(html: string): {
  villaId: string | null;
  doviz: string;
} {
  const fake =
    html.match(
      /id=["']fake-calendar["'][^>]*\bdata-id=["'](\d+)["']/i
    ) ??
    html.match(
      /\bdata-id=["'](\d+)["'][^>]*\bid=["']fake-calendar["']/i
    );
  const doviz =
    html.match(/fake-calendar[^>]*\bdata-doviz=["']([^"']+)["']/i)?.[1] ??
    "tl";
  return { villaId: fake?.[1] ?? null, doviz };
}

/** risusvillatatili.com / KVT — `.pricing-item` kartları (haftalık + gecelik). */
export function parseKvtPricingItems(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const chunks = html.split(/<div[^>]*\bpricing-item\b[^>]*>/i);
  let sourceId = 1;

  for (let index = 1; index < chunks.length; index++) {
    const block = (chunks[index] ?? "").slice(0, 8000);
    const text = stripTags(block);
    const rangeMatch = text.match(
      /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü.]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü.]+\s+\d{4})/u
    );
    if (!rangeMatch) continue;

    const range = parseTurkishDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;

    const priceCols = [
      ...block.matchAll(/class=["']col-2[^"']*["'][^>]*>([\s\S]*?)(?=<div class=["']col-2|<\/div>\s*<\/div>\s*<\/div>)/gi),
    ];
    const priceHits = priceCols
      .flatMap((match) => {
        const col = match[1] ?? "";
        const hit = col.match(
          /data-doviz=["']([^"']+)["'][^>]*\bdata-price=["'](\d+)["']/i
        );
        if (!hit) return [];
        const price = Number(hit[2]);
        if (!Number.isFinite(price) || price <= 0) return [];
        return [{ currency: mapCurrencyCode(hit[1]), price }];
      });

    if (priceHits.length === 0) continue;

    const nightly =
      priceHits.length >= 2
        ? priceHits.reduce((lowest, item) =>
            item.price < lowest.price ? item : lowest
          )
        : priceHits[0]!;
    const weekly =
      priceHits.length >= 2
        ? priceHits.reduce((highest, item) =>
            item.price > highest.price ? item : highest
          )
        : null;

    const minStayMatch = text.match(/(?:Minimum|Min\.?)\s+(\d+)\s+Gece/i);
    const titleMatch = block.match(/\btitle=["']([^"']+)["']/i);
    const cleaningMeta = parseCleaningRuleText(titleMatch?.[1]);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice: nightly.price,
        currency: nightly.currency,
        weeklyPrice: weekly && weekly.price > nightly.price ? weekly.price : null,
        minStayNights: minStayMatch ? Number(minStayMatch[1]) : null,
        cleaningDayCount: cleaningMeta.cleaningDayCount,
        cleaningFee: cleaningMeta.cleaningFee,
        cleaningFeeCurrency: cleaningMeta.cleaningFeeCurrency,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? nightly.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function looksLikeVillajoye(pageUrl: string, html: string): boolean {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (!host.includes("villajoye")) return false;
    return (
      html.includes("_Api_avalbooked.php") ||
      html.includes("form_listing_id") ||
      html.includes("fiyat_hesaplama.php")
    );
  } catch {
    return false;
  }
}

function extractVillajoyePropertyId(html: string): string | null {
  const fromApi = html.match(/_Api_avalbooked\.php\?pro_id=\s*(\d+)/i)?.[1];
  if (fromApi) return fromApi;
  const fromForm = html.match(/form_listing_id["']\s*:\s*(\d+)/i)?.[1];
  return fromForm?.trim() || null;
}

/** villajoye.com — dönemsel fiyat kartları (zazen / bazen / sazen). */
export function parseVillajoyeHtmlPeriods(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const deposit = damageDeposit ?? extractDamageDeposit(html);
  const prepaymentRate = parsePercentRate(
    html.match(/Ön Ödeme Tutarı:\s*%?\s*(\d+)/i)?.[1] ?? ""
  );
  const periods: MappedVillaPricePeriod[] = [];
  const blockRe =
    /<td[^>]*class=['"]zazen['"][^>]*>([^<]+)<\/td>[\s\S]*?bazen[^>]*>[\s\S]*?Gecelik<br>\s*([\d.,]+)\s*(TRY|TL|EUR|USD|GBP)[\s\S]*?<td[^>]*class=['"]sazen['"][^>]*>[\s\S]*?Minimum Kiralama:\s*(\d+)\s*gece/gi;
  let match: RegExpExecArray | null;
  let sourceId = 1;

  while ((match = blockRe.exec(html)) !== null) {
    const range = parseTurkishDateRange(match[1] ?? "");
    const nightlyPrice = Math.round(parseLocalizedMoney(match[2] ?? ""));
    const minStayNights = positiveInt(Number(match[4]));
    if (!range || !Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency: mapCurrencyCode(match[3] ?? "TRY"),
        minStayNights,
        prepaymentRate,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/** villajoye _Api_avalbooked bookings — giriş dahil, çıkış hariç. */
export function parseVillajoyeBookingOccupancy(
  bookings: { checkIn?: string; checkOut?: string }[]
): Map<string, VillaDayOccupancy> {
  const map = new Map<string, VillaDayOccupancy>();

  for (const booking of bookings) {
    const startKey = normalizeLooseDateKey(String(booking.checkIn ?? ""));
    const endKey = normalizeLooseDateKey(String(booking.checkOut ?? ""));
    if (!startKey || !endKey) continue;

    let cursor = parseDateKey(startKey);
    const end = parseDateKey(endKey);
    while (compareDates(cursor, end) < 0) {
      map.set(toDateKey(cursor), "BOOKED");
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return map;
}

function looksLikeRezervasyonyap(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("rezervasyonyap");
  } catch {
    return false;
  }
}

/** Next.js flight payload içindeki \\\" kaçışlarını iki kez çöz. */
function unescapeRezervasyonyapFlight(html: string): string {
  return html.replace(/\\"/g, '"').replace(/\\"/g, '"');
}

function extractJsonArrayAfterMarker(
  source: string,
  marker: string
): unknown[] | null {
  const keyIdx = source.indexOf(marker);
  if (keyIdx < 0) return null;
  let i = keyIdx + marker.length;
  while (i < source.length && source[i] !== "[") i++;
  if (source[i] !== "[") return null;

  let depth = 0;
  let inStr = false;
  let esc = false;
  const start = i;
  for (; i < source.length; i++) {
    const ch = source[i]!;
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === "\\") {
        esc = true;
        continue;
      }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(source.slice(start, i + 1));
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function parseRezervasyonyapPriceRules(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const decoded = unescapeRezervasyonyapFlight(html);
  const deposit = damageDeposit ?? {
    amount:
      positiveInt(
        Number(decoded.match(/"damageDepositAmount"\s*:\s*(\d+)/)?.[1] ?? "")
      ) ?? null,
    currency: "TL" as VillaPeriodCurrency,
  };

  let resolved: unknown[] | null = null;
  let from = 0;
  while (from < decoded.length) {
    const idx = decoded.indexOf('"priceRules":', from);
    if (idx < 0) break;
    const candidate = extractJsonArrayAfterMarker(
      decoded.slice(idx),
      '"priceRules":'
    );
    if (candidate && candidate.length > 0) {
      resolved = candidate;
      break;
    }
    from = idx + 1;
  }
  if (!resolved || resolved.length === 0) return [];

  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;

  for (const row of resolved) {
    if (!row || typeof row !== "object") continue;
    const item = row as {
      rule_json?: unknown;
      valid_from?: unknown;
      valid_to?: unknown;
    };
    const startKey = normalizeLooseDateKey(String(item.valid_from ?? ""));
    const endKey = normalizeLooseDateKey(String(item.valid_to ?? ""));
    if (!startKey || !endKey) continue;

    let rule: Record<string, unknown> = {};
    if (typeof item.rule_json === "string") {
      try {
        rule = JSON.parse(item.rule_json) as Record<string, unknown>;
      } catch {
        continue;
      }
    } else if (item.rule_json && typeof item.rule_json === "object") {
      rule = item.rule_json as Record<string, unknown>;
    }

    const nightlyPrice = Math.round(
      parseLocalizedMoney(String(rule.base_nightly ?? ""))
    );
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    const weeklyRaw = String(rule.weekly_total ?? "").trim();
    const weeklyPrice = weeklyRaw
      ? Math.round(parseLocalizedMoney(weeklyRaw))
      : null;
    const minStayNights = positiveInt(Number(rule.min_nights ?? ""));

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: parseDateKey(startKey),
        endDate: parseDateKey(endKey),
        nightlyPrice,
        weeklyPrice:
          weeklyPrice && Number.isFinite(weeklyPrice) && weeklyPrice > 0
            ? weeklyPrice
            : null,
        currency: "TL",
        minStayNights,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

export function parseRezervasyonyapDayOccupancy(
  html: string
): Map<string, VillaDayOccupancy> {
  const decoded = unescapeRezervasyonyapFlight(html);
  const map = new Map<string, VillaDayOccupancy>();
  const dayRe =
    /\{"day":"(\d{4}-\d{2}-\d{2})","is_available":(true|false),"price_override":"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = dayRe.exec(decoded)) !== null) {
    const key = match[1]!;
    if (match[2] === "false") {
      map.set(key, "BOOKED");
    }
  }
  return map;
}

function scrapeRezervasyonyapFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeRezervasyonyap(pageUrl)) return null;

  let periods = parseRezervasyonyapPriceRules(html);
  const occupancyByDateKey = parseRezervasyonyapDayOccupancy(html);

  if (periods.length === 0) {
    // Yedek: günlük price_override değerlerinden periyot üret
    const decoded = unescapeRezervasyonyapFlight(html);
    const dateKeys: string[] = [];
    const prices: number[] = [];
    const dayRe =
      /\{"day":"(\d{4}-\d{2}-\d{2})","is_available":(?:true|false),"price_override":"([^"]*)"/g;
    let match: RegExpExecArray | null;
    while ((match = dayRe.exec(decoded)) !== null) {
      const price = Math.round(parseLocalizedMoney(match[2] ?? ""));
      if (!Number.isFinite(price) || price <= 0) continue;
      dateKeys.push(match[1]!);
      prices.push(price);
    }
    periods = collapseDailyPricesToPeriods(dateKeys, prices, "TL");
    if (periods.length === 0) return null;
    warnings.push(
      "rezervasyonyap priceRules okunamadı; günlük fiyatlardan periyot üretildi"
    );
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "rezervasyonyap fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "rezervasyonyap",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

async function scrapeVillajoyeFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeVillajoye(pageUrl, html)) return null;

  const deposit = extractDamageDeposit(html);
  let periods = parseVillajoyeHtmlPeriods(html, deposit);
  const propertyId = extractVillajoyePropertyId(html);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  if (propertyId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    try {
      const data = (await fetchJson(
        `${originFromUrl(pageUrl)}/admin/include/_Api_avalbooked.php?pro_id=${encodeURIComponent(propertyId)}`,
        { referer: pageUrl }
      )) as unknown;

      if (Array.isArray(data)) {
        const bookings = Array.isArray(data[1])
          ? (data[1] as { checkIn?: string; checkOut?: string }[])
          : [];
        for (const [key, value] of parseVillajoyeBookingOccupancy(bookings)) {
          occupancyByDateKey.set(key, value);
        }

        if (periods.length === 0 && Array.isArray(data[0])) {
          const dateKeys: string[] = [];
          const prices: number[] = [];
          for (const item of data[0] as { date?: string; text?: string }[]) {
            const key = normalizeLooseDateKey(String(item?.date ?? ""));
            const price = Math.round(
              parseLocalizedMoney(
                stripTags(String(item?.text ?? "")).replace(/[^\d.,]/g, "")
              )
            );
            if (!key || !Number.isFinite(price) || price <= 0) continue;
            dateKeys.push(key);
            prices.push(price);
          }
          dateKeys.sort();
          periods = collapseDailyPricesToPeriods(dateKeys, prices, "TL").map(
            (period) => ({
              ...period,
              damageDeposit: deposit.amount,
              damageDepositCurrency: deposit.currency,
            })
          );
        }
      } else {
        warnings.push("villajoye takvim API beklenen formatta değil");
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `villajoye müsaitlik API başarısız: ${error.message}`
          : "villajoye müsaitlik API başarısız"
      );
    }
  } else {
    warnings.push("villajoye ilan id (pro_id) bulunamadı");
  }

  if (periods.length === 0) return null;

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "villajoye fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "villajoye",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

async function scrapeKvtFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeKvtPricing(pageUrl, html)) return null;

  const deposit = extractDamageDeposit(html);
  const periods = parseKvtPricingItems(html, deposit);
  const meta = extractKvtCalendarMeta(html);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  if (meta.villaId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    try {
      const body = await fetchText(`${originFromUrl(pageUrl)}/ajax/villatarih`, {
        method: "POST",
        body: `id=${encodeURIComponent(meta.villaId)}&doviz=${encodeURIComponent(meta.doviz || "tl")}`,
        referer: pageUrl,
      });
      if (body.includes("##")) {
        const occ = parseBoceksoftVillatarihResponse(body);
        for (const [key, value] of occ) occupancyByDateKey.set(key, value);
      } else {
        warnings.push("KVT takvim yanıtı beklenen formatta değil");
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `KVT müsaitlik AJAX başarısız: ${error.message}`
          : "KVT müsaitlik AJAX başarısız"
      );
    }
  } else {
    warnings.push("KVT takvim villa id (fake-calendar) bulunamadı");
  }

  if (periods.length === 0) return null;

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "KVT fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "kvt",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeTatilkentim(pageUrl: string, html: string): boolean {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (!host.includes("tatilkentim")) return false;
    return html.includes("pricing-item") && html.includes("daily-price");
  } catch {
    return false;
  }
}

function extractTatilkentimTryPricingHtml(html: string): string {
  const start = html.search(/\bid=["']TRYTabPane["']/i);
  if (start < 0) return html;
  const end = html.search(/\bid=["']USDTabPane["']/i);
  if (end > start) return html.slice(start, end);
  return html.slice(start);
}

function parseTatilkentimMoneyLabel(raw: string): {
  amount: number | null;
  currency: VillaPeriodCurrency;
} {
  const text = stripTags(raw).trim();
  const currency = mapCurrencyCode(
    text.match(/(TL|EUR|USD|GBP|₺|€|\$|£)/i)?.[1] ?? "TL"
  );
  const digits = text.replace(/[^\d.,]/g, "").trim();
  if (!digits) return { amount: null, currency };

  let amount: number;
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(digits)) {
    amount = Number(digits.replace(/,/g, ""));
  } else {
    amount = Math.round(parseLocalizedMoney(digits));
  }

  return { amount: positiveInt(amount), currency };
}

/** tatilkentim.com — `.pricing-item` + `.daily-price` / `.weekly-price` (TRY sekmesi). */
export function parseTatilkentimPricingItems(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const scope = extractTatilkentimTryPricingHtml(html);
  const periods: MappedVillaPricePeriod[] = [];
  const chunks = scope.split(/<div[^>]*\bpricing-item\b[^>]*>/i);
  let sourceId = 1;

  for (let index = 1; index < chunks.length; index++) {
    const block = (chunks[index] ?? "").slice(0, 4000);
    const text = stripTags(block);
    const rangeMatch = text.match(
      /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü.]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü.]+\s+\d{4})/u
    );
    if (!rangeMatch) continue;

    const range = parseTurkishDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;

    const dailyMatch = block.match(/class=["']daily-price["'][^>]*>([^<]+)</i);
    if (!dailyMatch) continue;

    const nightlyParsed = parseTatilkentimMoneyLabel(dailyMatch[1]!);
    const nightlyAmount = nightlyParsed.amount;
    if (!nightlyAmount) continue;

    const currency = nightlyParsed.currency;
    const weeklyMatch = block.match(/class=["']weekly-price["'][^>]*>([^<]+)</i);
    const weeklyParsed = weeklyMatch
      ? parseTatilkentimMoneyLabel(weeklyMatch[1]!)
      : { amount: null, currency };
    const weeklyAmount = weeklyParsed.amount;
    const minStayMatch = text.match(/(?:Minimum|Min\.?)[^0-9]*(\d+)\s+Gece/i);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice: nightlyAmount,
        currency,
        weeklyPrice:
          weeklyAmount && weeklyAmount > nightlyAmount ? weeklyAmount : null,
        minStayNights: minStayMatch ? Number(minStayMatch[1]) : null,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function parseTurkishMonthYearLabel(
  raw: string
): { year: number; month: number } | null {
  const text = decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
  const match = text.match(/^([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$/u);
  if (!match) return null;

  const monthName = match[1]!.toLocaleLowerCase("tr-TR");
  const month = TURKISH_MONTHS[monthName];
  const year = Number(match[2]);
  if (!month || !Number.isFinite(year)) return null;
  return { year, month };
}

/**
 * Tatilkentim `/villa/{id}/calendar` HTML.
 * - `day-rented` / `day-checkin` = dolu gece (kapama)
 * - yalnız `day-checkout` = çıkış günü (gece boş)
 */
export function parseTatilkentimCalendar(html: string): {
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  checkInDateKeys: Set<string>;
} {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const blocks = html.split(/<div class="calendar-month">/i).slice(1);

  for (const block of blocks) {
    const labelEnd = block.indexOf("<");
    const monthYear = parseTurkishMonthYearLabel(
      labelEnd >= 0 ? block.slice(0, labelEnd) : block
    );
    if (!monthYear) continue;

    const daysStart = block.search(/<div class="calendar-days">/i);
    const daysSection = daysStart >= 0 ? block.slice(daysStart) : block;

    const dayRe = /<div([^>]*)>\s*(?:<span>(\d+)<\/span>\s*)?<\/div>/gi;
    let match: RegExpExecArray | null;
    while ((match = dayRe.exec(daysSection)) !== null) {
      const attrs = match[1] ?? "";
      const dayText = match[2];
      if (!dayText) continue;

      const day = Number(dayText);
      if (!Number.isFinite(day) || day <= 0) continue;

      const key = `${monthYear.year}-${String(monthYear.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isRented = /\bday-rented\b/i.test(attrs);
      const isCheckIn = /\bday-checkin\b/i.test(attrs);

      if (isCheckIn) checkInDateKeys.add(key);
      if (isRented || isCheckIn) {
        occupancyByDateKey.set(key, "BOOKED");
      }
    }
  }

  return { occupancyByDateKey, checkInDateKeys };
}

/** @deprecated parseTatilkentimCalendar kullanın */
export function parseTatilkentimCalendarOccupancy(
  html: string
): Map<string, VillaDayOccupancy> {
  return parseTatilkentimCalendar(html).occupancyByDateKey;
}

function extractTatilkentimVillaId(html: string): string | null {
  return html.match(/\/villa\/(\d+)\/calendar/i)?.[1] ?? null;
}

async function scrapeTatilkentimFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeTatilkentim(pageUrl, html)) return null;

  const deposit = extractDamageDeposit(html);
  const periods = parseTatilkentimPricingItems(html, deposit);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const villaId = extractTatilkentimVillaId(html);

  if (villaId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    try {
      const calendarHtml = await fetchText(
        `${originFromUrl(pageUrl)}/villa/${encodeURIComponent(villaId)}/calendar`,
        { referer: pageUrl }
      );
      const parsed = parseTatilkentimCalendar(calendarHtml);
      for (const [key, value] of parsed.occupancyByDateKey) {
        occupancyByDateKey.set(key, value);
      }
      for (const key of parsed.checkInDateKeys) {
        checkInDateKeys.add(key);
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Tatilkentim takvim sayfası alınamadı: ${error.message}`
          : "Tatilkentim takvim sayfası alınamadı"
      );
    }
  } else {
    warnings.push("Tatilkentim villa id (calendar) bulunamadı");
  }

  if (periods.length === 0) return null;

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Tatilkentim fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "tatilkentim",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    checkInDateKeys,
    warnings,
  };
}

const VILLASAYFAM_API = "https://api.villasayfam.com";

function looksLikeVillasayfam(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("villasayfam");
  } catch {
    return false;
  }
}

function extractVillasayfamSlug(pageUrl: string): string | null {
  try {
    const match = new URL(pageUrl).pathname.match(/\/villa\/([^/]+)\/?$/i);
    return match?.[1]?.trim() || null;
  } catch {
    return null;
  }
}

async function fetchVillasayfamJson<T>(
  pathAndQuery: string,
  referer: string
): Promise<T> {
  const response = await scrapeHttpFetch(`${VILLASAYFAM_API}${pathAndQuery}`, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/json, text/plain, */*",
      Origin: "https://www.villasayfam.com",
      Referer: referer,
      "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
    },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Villa Sayfam API ${response.status}: ${pathAndQuery}`);
  }
  return (await response.json()) as T;
}

type VillasayfamPricePeriodRow = {
  startDate?: string;
  endDate?: string;
  price?: number;
  currency?: string;
  minStay?: number | null;
};

type VillasayfamAvailabilityRow = {
  source?: string;
  startDate?: string;
  endDate?: string;
};

export function parseVillasayfamPricePeriods(
  rows: VillasayfamPricePeriodRow[],
  damageDeposit: number | null
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;

  for (const row of rows) {
    const startDate = parseIsoLikeDate(String(row.startDate ?? ""));
    const endDate = parseIsoLikeDate(String(row.endDate ?? ""));
    const nightlyPrice = positiveInt(Number(row.price));
    if (!startDate || !endDate || !nightlyPrice) continue;
    if (compareDates(startDate, endDate) > 0) continue;

    const currency = mapCurrencyCode(row.currency);
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        currency,
        minStayNights: positiveInt(Number(row.minStay)),
        damageDeposit,
        damageDepositCurrency: currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

export function parseVillasayfamAvailability(
  rows: VillasayfamAvailabilityRow[]
): Map<string, VillaDayOccupancy> {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  const sorted = [...rows].sort((a, b) =>
    String(a.startDate ?? "").localeCompare(String(b.startDate ?? ""))
  );

  for (let index = 0; index < sorted.length; index += 1) {
    const row = sorted[index]!;
    const source = String(row.source ?? "").toUpperCase();
    if (source && source !== "BLOCK" && source !== "BOOKING") continue;

    const start = parseIsoLikeDate(String(row.startDate ?? ""));
    const end = parseIsoLikeDate(String(row.endDate ?? ""));
    if (!start || !end) continue;

    // Villa Sayfam API: startDate = giriş günü, endDate = son dolu gece (dahil).
    // Örn. 24–27 Temmuz rezervasyonu → start=24, end=26; çıkış 27 sabahı boş kalır.
    const cursor = new Date(start);
    while (compareDates(cursor, end) <= 0) {
      occupancyByDateKey.set(toDateKey(cursor), "BOOKED");
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return occupancyByDateKey;
}

async function scrapeVillasayfamFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeVillasayfam(pageUrl)) return null;

  const slug = extractVillasayfamSlug(pageUrl);
  if (!slug) {
    warnings.push("Villa Sayfam slug (URL /villa/{slug}) bulunamadı");
    return null;
  }

  type ApiWrap<T> = { content?: T };
  type VillaContent = {
    id?: string;
    name?: string;
    deposit?: string | number | null;
    pricePeriods?: VillasayfamPricePeriodRow[];
  };

  let villaPayload: ApiWrap<VillaContent>;
  try {
    villaPayload = await fetchVillasayfamJson<ApiWrap<VillaContent>>(
      `/v1/villas/${encodeURIComponent(slug)}`,
      pageUrl
    );
  } catch (error) {
    warnings.push(
      error instanceof Error ? error.message : "Villa Sayfam villa API hatası"
    );
    return null;
  }

  const villa = villaPayload.content;
  const villaUuid = villa?.id?.trim();
  if (!villa || !villaUuid) {
    warnings.push("Villa Sayfam villa UUID alınamadı");
    return null;
  }

  const depositRaw =
    typeof villa.deposit === "number"
      ? villa.deposit
      : Number(String(villa.deposit ?? "").replace(/[^\d.]/g, ""));
  const damageDeposit =
    Number.isFinite(depositRaw) && depositRaw > 0 ? Math.round(depositRaw) : null;

  const periods = parseVillasayfamPricePeriods(villa.pricePeriods ?? [], damageDeposit);
  if (periods.length === 0) {
    warnings.push("Villa Sayfam fiyat periyodu bulunamadı");
    return null;
  }

  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const today = startOfDay(new Date());
  const rangeStart = periods[0]!.startDate;
  const rangeEnd = periods[periods.length - 1]!.endDate;
  const availStart = compareDates(rangeStart, today) < 0 ? today : rangeStart;
  const availEnd = new Date(rangeEnd);
  availEnd.setMonth(availEnd.getMonth() + 6);

  await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
  try {
    const startKey = toDateKey(availStart);
    const endKey = toDateKey(availEnd);
    const availPayload = await fetchVillasayfamJson<
      ApiWrap<{ data?: VillasayfamAvailabilityRow[] }>
    >(
      `/v1/villas/${encodeURIComponent(villaUuid)}/availability?startDate=${startKey}&endDate=${endKey}`,
      pageUrl
    );
    for (const [key, value] of parseVillasayfamAvailability(
      availPayload.content?.data ?? []
    )) {
      occupancyByDateKey.set(key, value);
    }
  } catch (error) {
    warnings.push(
      error instanceof Error
        ? `Villa Sayfam müsaitlik API: ${error.message}`
        : "Villa Sayfam müsaitlik API alınamadı"
    );
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Villa Sayfam fiyatları alındı; müsaitlik takvimi boş veya okunamadı"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "villasayfam",
    pageTitle: villa.name?.trim() || extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeYazlikcim(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("yazlikcim");
  } catch {
    return false;
  }
}

/** schema.org AggregateOffer veya detay kutusundaki min-max gecelik. */
export function extractYazlikcimPriceRange(
  html: string
): { low: number; high: number; currency: VillaPeriodCurrency } | null {
  const schema =
    html.match(
      /"@type"\s*:\s*"AggregateOffer"[\s\S]*?"lowPrice"\s*:\s*"([\d.]+)"[\s\S]*?"highPrice"\s*:\s*"([\d.]+)"/i
    ) ??
    html.match(/"lowPrice"\s*:\s*"([\d.]+)"[\s\S]*?"highPrice"\s*:\s*"([\d.]+)"/i) ??
    html.match(/lowPrice\\":\\"([\d.]+)\\",\\"highPrice\\":\\"([\d.]+)/) ??
    html.match(/"lowPrice"\s*:\s*"([\d.]+)"[\s\S]*?"highPrice"\s*:\s*null/i) ??
    html.match(/lowPrice\\":\\"([\d.]+)\\",\\"highPrice\\":null/);
  if (schema) {
    const low = Math.round(parseLocalizedMoney(schema[1]!));
    const high = schema[2]
      ? Math.round(parseLocalizedMoney(schema[2]))
      : low;
    if (low > 0 && high >= low) {
      return { low, high, currency: "TL" };
    }
  }

  const hero = html.match(
    /paymentRspFs[^>]*>[\s\S]{0,500}?data-price=["'](\d+)["'][\s\S]{0,120}?data-price=["'](\d+)["']/i
  );
  if (hero) {
    const low = Number(hero[1]);
    const high = Number(hero[2]);
    if (low > 0 && high >= low) {
      return { low, high, currency: "TL" };
    }
  }

  return null;
}

const YAZLIKCIM_MONTH_NAMES: Record<string, number> = {
  ocak: 1,
  şubat: 2,
  subat: 2,
  mart: 3,
  nisan: 4,
  mayıs: 5,
  mayis: 5,
  haziran: 6,
  temmuz: 7,
  ağustos: 8,
  agustos: 8,
  eylül: 9,
  eylul: 9,
  ekim: 10,
  kasım: 11,
  kasim: 11,
  aralık: 12,
  aralik: 12,
};

function parseYazlikcimMonthList(raw: string): number[] {
  const months = new Set<number>();
  const chunks = raw.split(/,|ve/gi);
  for (const chunk of chunks) {
    const normalized = chunk
      .toLocaleLowerCase("tr-TR")
      .replace(/&uuml;/g, "ü")
      .replace(/&ouml;/g, "ö")
      .replace(/&ccedil;/g, "ç")
      .replace(/&nbsp;/g, " ")
      .trim();
    for (const [name, month] of Object.entries(YAZLIKCIM_MONTH_NAMES)) {
      if (normalized.includes(name)) months.add(month);
    }
  }
  return [...months].sort((a, b) => a - b);
}

/** SSS metnindeki kış / düşük / yüksek sezon ayları. */
export function parseYazlikcimSeasonMonths(html: string): {
  winter: number[];
  low: number[];
  high: number[];
} {
  const defaults = {
    winter: [1, 2, 3, 4, 11, 12],
    low: [5, 6, 9, 10],
    high: [7, 8],
  };

  const text = stripTags(html);
  const winterMatch = text.match(
    /([A-Za-zÇĞİÖŞÜçğıöşü,&\s]+)\s+aylar[ıi]\s+K[ıi]ş\s+Sezon/i
  );
  const lowMatch = text.match(
    /([A-Za-zÇĞİÖŞÜçğıöşü,&\s]+)\s+aylar[ıi]\s+D[üu]ş[üu]k\s+Sezon/i
  );
  const highMatch = text.match(
    /([A-Za-zÇĞİÖŞÜçğıöşü,&\s]+)\s+aylar[ıi]\s+Y[üu]ksek\s+Sezon/i
  );

  const winter = winterMatch ? parseYazlikcimMonthList(winterMatch[1]!) : defaults.winter;
  const low = lowMatch ? parseYazlikcimMonthList(lowMatch[1]!) : defaults.low;
  const high = highMatch ? parseYazlikcimMonthList(highMatch[1]!) : defaults.high;

  if (winter.length === 0 || low.length === 0 || high.length === 0) {
    return defaults;
  }
  return { winter, low, high };
}

function lastDayOfMonth(year: number, month: number): Date {
  return startOfDay(new Date(year, month, 0));
}

function monthTier(
  month: number,
  seasons: { winter: number[]; low: number[]; high: number[] }
): "winter" | "low" | "high" | null {
  if (seasons.winter.includes(month)) return "winter";
  if (seasons.low.includes(month)) return "low";
  if (seasons.high.includes(month)) return "high";
  return null;
}

/** Takvim günlük fiyatı yoksa schema min-max + sezon aylarından yıllık periyot üretir. */
export function buildYazlikcimSeasonFallbackPeriods(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const range = extractYazlikcimPriceRange(html);
  if (!range) return [];

  const seasons = parseYazlikcimSeasonMonths(html);
  const midPrice = Math.round((range.low + range.high) / 2);
  const tierPrice: Record<"winter" | "low" | "high", number> = {
    winter: range.low,
    low: midPrice,
    high: range.high,
  };

  const nowYear = new Date().getFullYear();
  const years = [nowYear, nowYear + 1];
  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;

  for (const year of years) {
    let runTier: "winter" | "low" | "high" | null = null;
    let runStartMonth = 1;

    const flushRun = (endMonth: number) => {
      if (!runTier) return;
      periods.push(
        buildMappedPeriod({
          sourceId: sourceId++,
          startDate: startOfDay(new Date(year, runStartMonth - 1, 1)),
          endDate: lastDayOfMonth(year, endMonth),
          nightlyPrice: tierPrice[runTier],
          currency: range.currency,
          damageDeposit: damageDeposit?.amount ?? null,
          damageDepositCurrency: damageDeposit?.currency ?? range.currency,
        })
      );
      runTier = null;
    };

    for (let month = 1; month <= 12; month++) {
      const tier = monthTier(month, seasons);
      if (!tier) continue;
      if (runTier === tier) continue;
      if (runTier) flushRun(month - 1);
      runTier = tier;
      runStartMonth = month;
    }
    if (runTier) flushRun(12);
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function looksLikeVillaoteltatili(pageUrl: string, html: string): boolean {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (host.includes("villaoteltatili")) return true;
  } catch {
    // ignore
  }
  return (
    html.includes("bravo_booking_data") &&
    (html.includes("loadDates") || html.includes("load_dates_url"))
  );
}

function extractVillaoteltatiliMeta(html: string): {
  serviceId: string | null;
  loadDatesUrl: string | null;
} {
  const bravoMatch = html.match(/bravo_booking_data\s*=\s*(\{[\s\S]*?\})\s*[\r\n;]/);
  if (bravoMatch?.[1]) {
    try {
      const data = JSON.parse(bravoMatch[1]) as { id?: number | string };
      if (data.id != null && String(data.id).trim()) {
        const loadDatesUrl =
          html.match(/load_dates_url\s*:\s*['"]([^'"]+)['"]/i)?.[1] ??
          html.match(
            /availability\/loadDates["']?\s*,[\s\S]{0,120}?url\s*:\s*["']([^"']+)["']/i
          )?.[1] ??
          null;
        return { serviceId: String(data.id), loadDatesUrl };
      }
    } catch {
      // fall through
    }
  }

  const hiddenId = html.match(
    /<input[^>]+name=["']service_id["'][^>]+value=["'](\d+)["']/i
  )?.[1];
  const loadDatesUrl =
    html.match(/load_dates_url\s*:\s*['"]([^'"]+)['"]/i)?.[1] ?? null;
  return {
    serviceId: hiddenId?.trim() || null,
    loadDatesUrl,
  };
}

function extractVillaoteltatiliPrepaymentRate(html: string): number | null {
  const percentMatch = html.match(
    /"deposit_type"\s*:\s*"percent"[\s\S]{0,80}?"deposit_amount"\s*:\s*"(\d{1,3})"/i
  );
  if (percentMatch?.[1]) return parsePercentRate(percentMatch[1]);
  const percentAlt = html.match(
    /"deposit_amount"\s*:\s*"(\d{1,3})"[\s\S]{0,80}?"deposit_type"\s*:\s*"percent"/i
  );
  if (percentAlt?.[1]) return parsePercentRate(percentAlt[1]);
  return null;
}

function parseVillaoteltatiliDateRange(
  raw: string
): { start: Date; end: Date } | null {
  const text = decodeHtmlEntities(raw)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = text.split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;

  const parsePart = (value: string): Date | null => {
    const key = normalizeLooseDateKey(value.trim());
    return key ? parseDateKey(key) : null;
  };

  const start = parsePart(parts[0]!);
  const end = parsePart(parts[1]!);
  if (!start || !end || compareDates(start, end) > 0) return null;
  return { start, end };
}

export function parseVillaoteltatiliPriceTable(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  const chunks = html.split(
    /<div[^>]*class=["'][^"']*\bliketablerow\b[^"']*["'][^>]*>/i
  );

  for (let i = 1; i < chunks.length; i++) {
    const block = (chunks[i] ?? "").slice(0, 2500);
    const text = stripTags(block);
    const rangeMatch = text.match(
      /(\d{1,2}\.\d{1,2}\.\d{2,4})\s*[-–—]\s*(\d{1,2}\.\d{1,2}\.\d{2,4})/
    );
    if (!rangeMatch) continue;

    const range = parseVillaoteltatiliDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;

    const nightlyMatch =
      block.match(/(\d[\d.,]*)\s*₺[^<]{0,40}Gecelik/i) ??
      text.match(/(\d[\d.,]*)\s*₺[^A-Za-z]{0,20}Gecelik/i);
    if (!nightlyMatch?.[1]) continue;

    const nightlyPrice = parseTurkishMoneyAmount(nightlyMatch[1]);
    if (!nightlyPrice) continue;

    const weeklyMatch =
      block.match(/(\d[\d.,]*)\s*₺[^<]{0,40}Haftal/i) ??
      text.match(/(\d[\d.,]*)\s*₺[^A-Za-z]{0,20}Haftal/i);
    const weeklyPrice = weeklyMatch?.[1]
      ? parseTurkishMoneyAmount(weeklyMatch[1])
      : null;

    const dedupeKey = `${toDateKey(range.start)}|${toDateKey(range.end)}|${nightlyPrice}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency: "TL",
        weeklyPrice,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? "TL",
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

type VillaoteltatiliCalendarEvent = {
  start?: string;
  start_date?: string;
  end?: string;
  end_date?: string;
  price?: string | number;
  active?: number | string | boolean;
  event?: string;
  title?: string;
  is_default?: boolean;
  classNames?: string[] | string;
};

function villaoteltatiliEventDateKey(
  event: VillaoteltatiliCalendarEvent
): string | null {
  const raw =
    event.start ??
    (typeof event.start_date === "string" ? event.start_date.slice(0, 10) : "");
  return normalizeLooseDateKey(String(raw ?? ""));
}

function villaoteltatiliClassNames(
  event: VillaoteltatiliCalendarEvent
): string[] {
  const raw = event.classNames;
  if (Array.isArray(raw)) return raw.map((name) => String(name));
  if (typeof raw === "string") {
    return raw.split(/[\s,]+/).filter(Boolean);
  }
  return [];
}

function villaoteltatiliEventDateKeys(
  event: VillaoteltatiliCalendarEvent
): string[] {
  const start = villaoteltatiliEventDateKey(event);
  if (!start) return [];
  const endRaw =
    event.end ??
    (typeof event.end_date === "string" ? event.end_date.slice(0, 10) : "");
  const end = normalizeLooseDateKey(String(endRaw ?? ""));
  if (!end || end === start) return [start];
  return enumerateDateKeys(start, end);
}

function villaoteltatiliIsInactive(event: VillaoteltatiliCalendarEvent): boolean {
  const active = event.active;
  if (active === 0 || active === false || active === "0") return true;
  if (typeof active === "string" && active.trim() !== "" && Number(active) === 0) {
    return true;
  }
  return false;
}

function isVillaoteltatiliBlockedEvent(
  event: VillaoteltatiliCalendarEvent
): boolean {
  const classes = villaoteltatiliClassNames(event);
  const label = String(event.event ?? event.title ?? "");
  const blockedByClass = classes.some((name) => /blocked/i.test(name));
  const blockedByLabel = /engellen|kapal[ıi]|dolu|rezerve/i.test(label);
  if (blockedByClass || blockedByLabel) return true;
  if (event.is_default) return false;
  // Bravo: active=0 + fiyat = kapalı gün (takvimde fiyat görünür ama müsait değil)
  const price = Number(event.price);
  return villaoteltatiliIsInactive(event) && Number.isFinite(price) && price > 0;
}

/**
 * Bravo/villaoteltatili üçgenleri (site UI ile uyumlu):
 * - altucgen = giriş yarımı → Engellenmiş bloğunun hemen önünde ise o gece BOOKED + Giriş
 * - ustucgen = çıkış / sonraki müsait yarım (gece modelinde ekstra gece yazılmaz)
 */
export function parseVillaoteltatiliCalendar(events: VillaoteltatiliCalendarEvent[]): {
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  checkInDateKeys: Set<string>;
} {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const eventByDateKey = new Map<string, VillaoteltatiliCalendarEvent>();

  for (const event of events) {
    for (const key of villaoteltatiliEventDateKeys(event)) {
      eventByDateKey.set(key, event);
    }
  }

  for (const event of events) {
    const keys = villaoteltatiliEventDateKeys(event);
    if (keys.length === 0) continue;
    if (!isVillaoteltatiliBlockedEvent(event)) continue;
    for (const key of keys) occupancyByDateKey.set(key, "BOOKED");
  }

  for (const event of events) {
    const keys = villaoteltatiliEventDateKeys(event);
    if (keys.length === 0) continue;
    const classes = villaoteltatiliClassNames(event);
    const hasAltUcg = classes.some((name) => /altucgen/i.test(name));
    const hasUstUcg = classes.some((name) => /ustucgen/i.test(name));
    const hasBoth =
      (hasAltUcg && hasUstUcg) ||
      classes.some((name) => /check[-_]?in[-_]?out|inout/i.test(name));

    // Aynı gün çıkış+giriş: gece yeni konuğa aittir.
    if (hasBoth) {
      for (const key of keys) occupancyByDateKey.set(key, "BOOKED");
      checkInDateKeys.add(keys[0]!);
      continue;
    }

    // altucgen + ertesi gün Engellenmiş/BOOKED → giriş günü (ör. 8 Eyl → 9–10 blok)
    if (hasAltUcg) {
      for (const key of keys) {
        const nextKey = addDaysToDateKey(key, 1);
        const nextEvent = eventByDateKey.get(nextKey);
        const nextBooked =
          occupancyByDateKey.get(nextKey) === "BOOKED" ||
          (nextEvent != null && isVillaoteltatiliBlockedEvent(nextEvent));
        if (!nextBooked) continue;
        occupancyByDateKey.set(key, "BOOKED");
        checkInDateKeys.add(key);
      }
    }
  }

  // Engellenmiş koşunun ilk günü (önünde altucgen yoksa) giriş kabul edilir.
  const bookedKeys = [...occupancyByDateKey.keys()].sort();
  for (const key of bookedKeys) {
    if (checkInDateKeys.has(key)) continue;
    const prevKey = addDaysToDateKey(key, -1);
    if (occupancyByDateKey.get(prevKey) === "BOOKED") continue;
    checkInDateKeys.add(key);
  }

  return { occupancyByDateKey, checkInDateKeys };
}

export function parseVillaoteltatiliOccupancy(
  events: VillaoteltatiliCalendarEvent[]
): Map<string, VillaDayOccupancy> {
  return parseVillaoteltatiliCalendar(events).occupancyByDateKey;
}

export function parseVillaoteltatiliDailyPrices(
  events: VillaoteltatiliCalendarEvent[],
  options?: { includeBlocked?: boolean }
): { dateKeys: string[]; prices: number[] } {
  const sorted = [...events].sort((a, b) =>
    String(a.start ?? a.start_date ?? "").localeCompare(
      String(b.start ?? b.start_date ?? "")
    )
  );
  const dateKeys: string[] = [];
  const prices: number[] = [];
  const includeBlocked = options?.includeBlocked === true;

  for (const event of sorted) {
    if (!includeBlocked) {
      if (villaoteltatiliIsInactive(event)) continue;
      if (isVillaoteltatiliBlockedEvent(event)) continue;
    }
    const price = Number(event.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const key = villaoteltatiliEventDateKey(event);
    if (!key) continue;
    dateKeys.push(key);
    prices.push(Math.round(price));
  }

  return { dateKeys, prices };
}

function parseVillaoteltatiliLoadDatesPayload(
  parsed: unknown
): VillaoteltatiliCalendarEvent[] {
  if (Array.isArray(parsed)) return parsed as VillaoteltatiliCalendarEvent[];
  if (parsed && typeof parsed === "object") {
    const rec = parsed as {
      events?: unknown;
      data?: unknown;
      dates?: unknown;
    };
    for (const value of [rec.events, rec.data, rec.dates]) {
      if (Array.isArray(value)) return value as VillaoteltatiliCalendarEvent[];
    }
  }
  throw new Error("loadDates yanıtı dizi değil");
}

async function fetchVillaoteltatiliLoadDates(
  pageUrl: string,
  serviceId: string,
  loadDatesUrl: string
): Promise<VillaoteltatiliCalendarEvent[]> {
  const startDate = startOfDay(new Date());
  const endDate = new Date(startDate);
  endDate.setMonth(endDate.getMonth() + 18);
  const origin = originFromUrl(pageUrl);
  const candidates = [
    loadDatesUrl,
    `${origin}/user/kiralik-villa/availability/loadDates`,
    `${origin}/booking/availability/loadDates`,
  ];
  const seen = new Set<string>();
  let lastError: Error | null = null;

  for (const candidate of candidates) {
    const url = new URL(candidate, origin);
    const hrefBase = `${url.origin}${url.pathname}`;
    if (seen.has(hrefBase)) continue;
    seen.add(hrefBase);
    url.searchParams.set("id", serviceId);
    url.searchParams.set("start", toDateKey(startDate));
    url.searchParams.set("end", toDateKey(endDate));
    try {
      const parsed = await fetchJson(url.toString(), { referer: pageUrl });
      return parseVillaoteltatiliLoadDatesPayload(parsed);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  throw lastError ?? new Error("loadDates alınamadı");
}

async function scrapeVillaoteltatiliFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeVillaoteltatili(pageUrl, html)) return null;

  const meta = extractVillaoteltatiliMeta(html);
  if (!meta.serviceId) {
    warnings.push("VillaOtelTatili service id bulunamadı");
    return null;
  }

  const deposit = extractDamageDeposit(html);
  let periods = parseVillaoteltatiliPriceTable(html, deposit);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const prepaymentRate = extractVillaoteltatiliPrepaymentRate(html);
  const loadDatesUrl =
    meta.loadDatesUrl ??
    `${originFromUrl(pageUrl)}/user/kiralik-villa/availability/loadDates`;

  try {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    const events = await fetchVillaoteltatiliLoadDates(
      pageUrl,
      meta.serviceId,
      loadDatesUrl
    );
    const parsedCalendar = parseVillaoteltatiliCalendar(events);
    for (const [key, status] of parsedCalendar.occupancyByDateKey) {
      occupancyByDateKey.set(key, status);
    }
    for (const key of parsedCalendar.checkInDateKeys) checkInDateKeys.add(key);

    if (events.length > 0 && occupancyByDateKey.size === 0) {
      warnings.push(
        "VillaOtelTatili takvimi alındı ama Engellenmiş gün bulunamadı"
      );
    }

    // Takvim günlük fiyatları engelli günleri de kapsar; HTML dönem tablosu
    // engelli aralıkları (01-02 / 09-10 Eyl) dışarıda bırakabiliyor.
    const htmlPeriodCount = periods.length;
    const daily = parseVillaoteltatiliDailyPrices(events, {
      includeBlocked: true,
    });
    if (daily.dateKeys.length > 0) {
      const fromCalendar = collapseDailyPricesToPeriods(
        daily.dateKeys,
        daily.prices,
        "TL"
      );
      if (fromCalendar.length > 0) {
        periods = fromCalendar.map((period) => ({
          ...period,
          damageDeposit: deposit.amount ?? period.damageDeposit,
          damageDepositCurrency:
            deposit.currency ?? period.damageDepositCurrency,
        }));
        if (htmlPeriodCount === 0) {
          warnings.push(
            "Dönem listesi HTML'de yoktu; takvim günlük fiyatlarından birleştirildi"
          );
        }
      }
    }
  } catch (error) {
    warnings.push(
      error instanceof Error
        ? `VillaOtelTatili loadDates başarısız: ${error.message}`
        : "VillaOtelTatili loadDates başarısız"
    );
  }

  if (periods.length === 0) return null;

  if (prepaymentRate) {
    for (const period of periods) {
      if (!period.prepaymentRate) period.prepaymentRate = prepaymentRate;
    }
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "villaoteltatili",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    checkInDateKeys,
    warnings,
  };
}

async function scrapeBoceksoft(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  const host = normalizeHost(new URL(pageUrl).hostname);
  const isYazlikcim = looksLikeYazlikcim(pageUrl);
  const deposit = extractDamageDeposit(html);
  let periods = parseBoceksoftPeriodList(html, deposit);
  if (periods.length === 0) {
    periods = parseBoceksoftPriceTable(html, deposit);
  }
  if (periods.length === 0) {
    periods = parseBoceksoftPriceRangeRows(html, deposit);
  }
  if (periods.length === 0) {
    periods = parseHtmlSeasonalNightlyPrices(html, deposit);
  }
  const meta = extractBoceksoftCalendarMeta(html);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  let usedYazlikcimFallback = false;

  const looksBocek =
    host.includes("dalvillalari") ||
    host.includes("kiralikvilladatatil") ||
    host.includes("yazvillalari") ||
    host.includes("birebirvilla") ||
    isYazlikcim ||
    Boolean(meta.villaId) ||
    html.includes("/ajax/villatarih") ||
    html.includes("boceksoft") ||
    html.includes("price-range-hover") ||
    html.includes('id="priceTable"') ||
    html.includes("id='priceTable'");

  if (!looksBocek && periods.length === 0) return null;

  if (meta.villaId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    try {
      const body = await fetchText(`${originFromUrl(pageUrl)}/ajax/villatarih`, {
        method: "POST",
        body: `id=${encodeURIComponent(meta.villaId)}&doviz=${encodeURIComponent(meta.doviz || "tl")}`,
        referer: pageUrl,
      });
      const occ = parseBoceksoftVillatarihResponse(body);
      for (const [k, v] of occ) occupancyByDateKey.set(k, v);

      // HTML periyot yoksa günlük fiyatlardan üret
      if (periods.length === 0) {
        const parts = body.split("##");
        const dateParts = (parts[8] ?? "").split(",");
        const priceParts = (parts[9] ?? "").split(",");
        const dates: string[] = [];
        const prices: number[] = [];
        const n = Math.min(dateParts.length, priceParts.length);
        for (let i = 0; i < n; i++) {
          const key = normalizeLooseDateKey((dateParts[i] ?? "").trim());
          const price = Number((priceParts[i] ?? "").trim().replace(",", "."));
          if (!key || !Number.isFinite(price) || price <= 0) continue;
          dates.push(key);
          prices.push(price);
        }
        periods = collapseDailyPricesToPeriods(
          dates,
          prices,
          mapCurrencyCode(meta.doviz)
        );
        if (periods.length > 0) {
          warnings.push(
            "Dönem listesi HTML'de yoktu; takvim günlük fiyatlarından birleştirildi"
          );
        }
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Müsaitlik AJAX başarısız: ${error.message}`
          : "Müsaitlik AJAX başarısız"
      );
    }
  } else {
    warnings.push("Takvim villa id (#calendar data-id) bulunamadı; sadece fiyat çekildi");
  }

  if (periods.length === 0 && isYazlikcim) {
    periods = buildYazlikcimSeasonFallbackPeriods(html, deposit);
    if (periods.length > 0) {
      usedYazlikcimFallback = true;
      warnings.push(
        "Yazlıkçım takviminde günlük fiyat yok; schema.org min-max ve sezon açıklamasından tahmini periyot oluşturuldu"
      );
    }
  }

  if (periods.length === 0 && occupancyByDateKey.size > 0) {
    warnings.push(
      "Dönem listesi HTML'de yok; yalnızca takvim müsaitliği aktarılacak (fiyatlar korunur)"
    );
  }

  if (periods.length === 0 && occupancyByDateKey.size === 0) {
    if (/fiyat bilgisi şu anda görüntülenemiyor/i.test(html)) {
      warnings.push("Bu villaya ait fiyat bilgisi şu anda görüntülenemiyor");
      return {
        sourceHost: host,
        strategy: usedYazlikcimFallback ? "yazlikcim" : "boceksoft",
        pageTitle: extractPageTitle(html),
        periods: [],
        occupancyByDateKey,
        warnings,
      };
    }
    return null;
  }

  return {
    sourceHost: host,
    strategy: usedYazlikcimFallback ? "yazlikcim" : "boceksoft",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

const VILLAVILLAM_API = "https://api.villavillam.com.tr";
const VILLACIM_API = "https://api.villacim.com.tr";
const TATILPREMIUM_API = "https://api.tatilpremium.com";
const VILLAPAKETI_API = "https://api.villapaketi.com";
const VILLACINIZ_API = "https://api.villaciniz.com.tr";
const VILLAYOLU_API = "https://api.villayolu.com";
const MUSTAKILVILLAM_API = "https://api.mustakilvillam.com";
const MYVILLACITY_API = "https://api.myvillacity.com";
const VILLAKILAVUZU_API = "https://api.villakilavuzu.com";
const OVILLAM_API = "https://api.ovillam.com";
const KIRALIKVILLANIZ_API = "https://api.kiralikvillaniz.com";
const VILLAEKSTRA_API = "https://api2.villaekstra.com";
const VILLAREYONU_API = "https://api.villareyonu.com";
const MYWORLDVILLA_API = "https://api.myworldvilla.com";
const HEPSIVILLA_API = "https://api.hepsivilla.com";
const KIRALIKVILLADATATIL_API = "https://api.kiralikvilladatatil.com";

type VillaApiSiteConfig = {
  apiHost: string;
  origin: string;
  hostKey:
    | "villavillam"
    | "villacim"
    | "tatilpremium"
    | "villapaketi"
    | "villaciniz"
    | "villayolu"
    | "mustakilvillam"
    | "myvillacity"
    | "villakilavuzu"
    | "ovillam"
    | "kiralikvillaniz"
    | "villaekstra"
    | "villareyonu"
    | "myworldvilla"
    | "hepsivilla"
    | "kiralikvilladatatil";
};

function resolveVillaApiSite(pageUrl: string): VillaApiSiteConfig | null {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (host.includes("hepsivilla")) {
      return {
        apiHost: HEPSIVILLA_API,
        origin: "https://www.hepsivilla.com",
        hostKey: "hepsivilla",
      };
    }
    if (host.includes("kiralikvilladatatil")) {
      return {
        apiHost: KIRALIKVILLADATATIL_API,
        origin: "https://www.kiralikvilladatatil.com",
        hostKey: "kiralikvilladatatil",
      };
    }
    if (host.includes("villavillam")) {
      return {
        apiHost: VILLAVILLAM_API,
        origin: "https://www.villavillam.com.tr",
        hostKey: "villavillam",
      };
    }
    if (host.includes("villacim")) {
      return {
        apiHost: VILLACIM_API,
        origin: "https://www.villacim.com.tr",
        hostKey: "villacim",
      };
    }
    if (host.includes("tatilpremium")) {
      return {
        apiHost: TATILPREMIUM_API,
        origin: "https://www.tatilpremium.com",
        hostKey: "tatilpremium",
      };
    }
    if (host.includes("villapaketi")) {
      return {
        apiHost: VILLAPAKETI_API,
        origin: "https://www.villapaketi.com",
        hostKey: "villapaketi",
      };
    }
    if (host.includes("villaciniz")) {
      return {
        apiHost: VILLACINIZ_API,
        origin: "https://www.villaciniz.com.tr",
        hostKey: "villaciniz",
      };
    }
    if (host.includes("villayolu")) {
      return {
        apiHost: VILLAYOLU_API,
        origin: "https://www.villayolu.com",
        hostKey: "villayolu",
      };
    }
    if (host.includes("mustakilvillam")) {
      return {
        apiHost: MUSTAKILVILLAM_API,
        origin: "https://www.mustakilvillam.com",
        hostKey: "mustakilvillam",
      };
    }
    if (host.includes("myvillacity")) {
      return {
        apiHost: MYVILLACITY_API,
        origin: "https://www.myvillacity.com",
        hostKey: "myvillacity",
      };
    }
    if (host.includes("villakilavuzu")) {
      return {
        apiHost: VILLAKILAVUZU_API,
        origin: "https://www.villakilavuzu.com",
        hostKey: "villakilavuzu",
      };
    }
    if (host.includes("ovillam")) {
      return {
        apiHost: OVILLAM_API,
        origin: "https://www.ovillam.com",
        hostKey: "ovillam",
      };
    }
    if (host.includes("kiralikvillaniz")) {
      return {
        apiHost: KIRALIKVILLANIZ_API,
        origin: "https://www.kiralikvillaniz.com.tr",
        hostKey: "kiralikvillaniz",
      };
    }
    if (host.includes("villaekstra")) {
      return {
        apiHost: VILLAEKSTRA_API,
        origin: "https://www.villaekstra.com",
        hostKey: "villaekstra",
      };
    }
    if (host.includes("villareyonu")) {
      return {
        apiHost: VILLAREYONU_API,
        origin: "https://www.villareyonu.com",
        hostKey: "villareyonu",
      };
    }
    if (host.includes("myworldvilla")) {
      return {
        apiHost: MYWORLDVILLA_API,
        origin: "https://www.myworldvilla.com",
        hostKey: "myworldvilla",
      };
    }
  } catch {
    return null;
  }
  return null;
}

function looksLikeVillaApiSite(pageUrl: string): boolean {
  return resolveVillaApiSite(pageUrl) !== null;
}

/** @deprecated resolveVillaApiSite kullanın */
function looksLikeVillavillam(pageUrl: string): boolean {
  return looksLikeVillaApiSite(pageUrl);
}

function currencyFromVillavillamSymbol(symbol: string | null | undefined): {
  apiCurrency: string;
  currency: VillaPeriodCurrency;
} {
  const raw = (symbol ?? "").trim();
  if (raw === "€" || /eur/i.test(raw)) return { apiCurrency: "EUR", currency: "EUR" };
  if (raw === "$" || /usd/i.test(raw)) return { apiCurrency: "USD", currency: "USD" };
  if (raw === "£" || /gbp/i.test(raw)) return { apiCurrency: "GBP", currency: "GBP" };
  return { apiCurrency: "TL", currency: "TL" };
}

function extractVillaApiEntity(html: string): {
  entityId: string;
  title: string | null;
  symbol: string | null;
  currencyCode: string | null;
  damageDeposit: number | null;
  result: Record<string, unknown>;
} | null {
  const data = parseNextDataJson(html);
  if (!data || typeof data !== "object") return null;
  const dataNode = (
    data as { props?: { pageProps?: { data?: Record<string, unknown> } } }
  ).props?.pageProps?.data;
  if (!dataNode || typeof dataNode !== "object") return null;
  const nested = dataNode.result;
  const result =
    nested && typeof nested === "object"
      ? (nested as Record<string, unknown>)
      : dataNode;
  const entityId = String(result.id ?? "").trim();
  if (!entityId) return null;
  const hasarRaw = result.hasar ?? result.depozito;
  const damageDeposit =
    typeof hasarRaw === "number"
      ? hasarRaw
      : typeof hasarRaw === "string"
        ? Number(String(hasarRaw).replace(/[^\d.]/g, ""))
        : NaN;
  return {
    entityId,
    title:
      typeof result.baslik === "string"
        ? result.baslik
        : typeof result.title === "string"
          ? result.title
          : null,
    symbol: typeof result.Symbol === "string" ? result.Symbol : null,
    currencyCode:
      typeof result.CurrencyCode === "string" ? result.CurrencyCode : null,
    damageDeposit:
      Number.isFinite(damageDeposit) && damageDeposit > 0 ? damageDeposit : null,
    result,
  };
}

function extractVillaApiEntityMeta(
  result: Record<string, unknown>
): ScrapedVillaPeriodMeta {
  const prepaymentRate = parsePercentRate(
    String(
      result.onOdemeOrani ??
        result.onodemeorani ??
        result.onOdeme ??
        result.kaporaOrani ??
        result.prepaymentRate ??
        result.depozito ??
        ""
    )
  );
  const commissionRate = parsePercentRate(
    String(
      result.komisyonOrani ??
        result.komisyonorani ??
        result.komisyon ??
        result.commissionRate ??
        ""
    )
  );
  const cleaningDayCount = positiveInt(
    Number(
      result.temizlikGun ??
        result.temizlikgun ??
        result.temizlikGunSayisi ??
        result.temizlikGece ??
        result.temizlikgece ??
        result.cleaningDayCount ??
        NaN
    )
  );
  const cleaningFee = positiveInt(
    Number(
      result.temizlikFiyat ??
        result.temizlikfiyat ??
        result.temizlik_fiyat ??
        NaN
    )
  );

  return {
    prepaymentRate,
    commissionRate,
    cleaningDayCount,
    cleaningFee,
    cleaningFeeCurrency: cleaningFee != null ? "TL" : undefined,
    damageDeposit: null,
    damageDepositCurrency: undefined,
  };
}

/** @deprecated extractVillaApiEntity kullanın */
function extractVillavillamEntity(html: string) {
  return extractVillaApiEntity(html);
}

/**
 * Astro / Flight gömülü payload: schema.org identifier veya /PriceList?id=.
 * hepsivilla + yeni villavillam sayfaları (__NEXT_DATA__ yok).
 */
export function extractEmbeddedVillaApiEntity(
  html: string
): ReturnType<typeof extractVillaApiEntity> {
  if (!html.trim()) return null;
  const normalized = normalizeRscHtml(html);

  const schemaId =
    html.match(
      /"@type"\s*:\s*"VacationRental"[\s\S]{0,500}?"identifier"\s*:\s*"(\d+)"/i
    )?.[1] ??
    html.match(
      /"identifier"\s*:\s*"(\d+)"[\s\S]{0,300}?"@type"\s*:\s*"VacationRental"/i
    )?.[1] ??
    null;

  const priceListId =
    normalized.match(/\/PriceList\?id=(\d+)/i)?.[1] ??
    html.match(/PriceList\?id=(\d+)/i)?.[1] ??
    null;

  const entityId = schemaId || priceListId;
  if (!entityId) return null;

  const symbol =
    extractRoutingField(normalized, "Symbol") ??
    (html.includes("€") ? "€" : "₺");
  const currencyCode =
    extractRoutingField(normalized, "CurrencyCode") ??
    extractRoutingField(normalized, "priceCurrency") ??
    (symbol === "€" ? "EUR" : "TRY");
  const title =
    html.match(
      /"@type"\s*:\s*"VacationRental"[\s\S]{0,400}?"name"\s*:\s*"([^"]+)"/i
    )?.[1] ?? null;
  const hasarRaw =
    extractRoutingField(normalized, "hasar") ??
    extractRoutingField(normalized, "depozito");
  const damageDeposit = hasarRaw
    ? Number(String(hasarRaw).replace(/[^\d.]/g, ""))
    : NaN;

  return {
    entityId,
    title,
    symbol,
    currencyCode,
    damageDeposit:
      Number.isFinite(damageDeposit) && damageDeposit > 0
        ? damageDeposit
        : null,
    result: {
      depozito: hasarRaw ?? "",
      hasar: hasarRaw ?? "",
      onOdemeOrani: hasarRaw ?? "",
      Symbol: symbol,
      CurrencyCode: currencyCode,
    },
  };
}

/** @deprecated extractEmbeddedVillaApiEntity */
export function extractHepsivillaApiEntity(html: string) {
  return extractEmbeddedVillaApiEntity(html);
}

/** RSC HTML: &quot; → " ve gereksiz escape temizliği (Flight payload eşlemesi için). */
function normalizeRscHtml(html: string): string {
  return decodeHtmlEntities(html).replace(/\\+"/g, '"');
}

/**
 * routingData / villa kartı alanları — klasik escaped veya Flight `[0,"value"]`.
 */
function extractRoutingField(chunk: string, key: string): string | null {
  const flight = chunk.match(
    new RegExp(`"${key}"\\s*:\\s*\\[\\s*0\\s*,\\s*"([^"]*)"\\s*\\]`)
  )?.[1];
  if (flight != null && flight !== "") return flight;
  const plain = chunk.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`))?.[1];
  if (plain != null && plain !== "") return plain;
  const escaped = chunk.match(
    new RegExp(`\\\\"${key}\\\\":\\\\"([^\\\\]*)\\\\"`)
  )?.[1];
  if (escaped != null && escaped !== "") return escaped;
  return extractEscapedRscField(chunk, key);
}

function slugMatchesRoutingUrl(
  urlPath: string,
  slug: string
): boolean {
  const urlSlug = (urlPath.split("/").filter(Boolean).pop() ?? "").replace(
    /-+$/g,
    ""
  );
  const pageSlug = slug.replace(/-+$/g, "");
  return (
    urlSlug.localeCompare(pageSlug, undefined, { sensitivity: "accent" }) === 0
  );
}

/** Next.js RSC `routingData` içinden villa entity id (tatilpremium, villapaketi, villaciniz, villayolu). */
export function extractTatilpremiumRoutingEntity(
  html: string,
  pageUrl: string
): ReturnType<typeof extractVillaApiEntity> {
  let slug = "";
  try {
    const parts = new URL(pageUrl).pathname.split("/").filter(Boolean);
    slug = parts[parts.length - 1] ?? "";
  } catch {
    return null;
  }
  if (!slug) return null;

  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const normalized = normalizeRscHtml(html);

  let entityId: string | null = null;
  let chunk = "";

  // Flight / RSC: "routingData":[0,{"id":[0,"7481"],..."url":[0,"/villa-zya"]}]
  {
    const flightRe =
      /"routingData"\s*:\s*\[\s*0\s*,\s*\{\s*"id"\s*:\s*\[\s*0\s*,\s*"(\d+)"\s*\][\s\S]{0,8000}?"url"\s*:\s*\[\s*0\s*,\s*"(\/[^"]+)"\s*\]/gi;
    let m: RegExpExecArray | null;
    while ((m = flightRe.exec(normalized)) !== null) {
      if (!slugMatchesRoutingUrl(m[2] ?? "", slug)) continue;
      entityId = m[1] ?? null;
      const start = m.index ?? 0;
      chunk = normalized.slice(start, start + 20000);
      break;
    }
  }

  // Klasik escaped JSON: routingData\":{\"id\":\"123\"...\"url\":\"/slug\"
  if (!entityId) {
    const classicRe = new RegExp(
      `routingData\\\\":\\{\\\\"id\\\\":\\\\"(\\d+)\\\\"[\\s\\S]*?\\\\"url\\\\":\\\\"/([^\\\\"]+)\\\\"`,
      "gi"
    );
    let m: RegExpExecArray | null;
    while ((m = classicRe.exec(html)) !== null) {
      if (!slugMatchesRoutingUrl(m[2] ?? "", slug)) continue;
      entityId = m[1] ?? null;
      const start = m.index ?? 0;
      chunk = html.slice(start, start + 12000);
      break;
    }
  }

  if (!entityId) {
    // Eski dar eşleşme (tam path, escaped)
    const exact = html.match(
      new RegExp(
        `routingData\\\\":\\{\\\\"id\\\\":\\\\"(\\d+)\\\\"[\\s\\S]*?\\\\"url\\\\":\\\\"/${escapedSlug}\\\\"`,
        "i"
      )
    );
    if (exact?.[1]) {
      entityId = exact[1];
      const start = exact.index ?? html.indexOf(exact[0]);
      chunk = html.slice(start, start + 12000);
    }
  }

  if (!entityId) {
    // Flight dar eşleşme (slug path)
    const exactFlight = normalized.match(
      new RegExp(
        `"routingData"\\s*:\\s*\\[\\s*0\\s*,\\s*\\{\\s*"id"\\s*:\\s*\\[\\s*0\\s*,\\s*"(\\d+)"\\s*\\][\\s\\S]{0,8000}?"url"\\s*:\\s*\\[\\s*0\\s*,\\s*"/${escapedSlug}"\\s*\\]`,
        "i"
      )
    );
    if (!exactFlight?.[1]) return null;
    entityId = exactFlight[1];
    const start = exactFlight.index ?? normalized.indexOf(exactFlight[0]);
    chunk = normalized.slice(start, start + 20000);
  }

  const hasarRaw = extractRoutingField(chunk, "hasar");
  const damageDeposit = hasarRaw
    ? Number(String(hasarRaw).replace(/[^\d.]/g, ""))
    : NaN;
  const depozito = extractRoutingField(chunk, "depozito");
  const symbol = extractRoutingField(chunk, "Symbol") ?? "₺";
  const currencyCode =
    extractRoutingField(chunk, "CurrencyCode") ??
    extractRoutingField(chunk, "FromCurrencyCode") ??
    "TRY";
  const title =
    extractRoutingField(chunk, "baslik") ??
    extractRoutingField(chunk, "kisa_icerik");

  return {
    entityId,
    title,
    symbol,
    currencyCode,
    damageDeposit:
      Number.isFinite(damageDeposit) && damageDeposit > 0 ? damageDeposit : null,
    result: {
      depozito: depozito ?? "",
      hasar: hasarRaw ?? "",
      onOdemeOrani: depozito ?? "",
      Symbol: symbol,
      CurrencyCode: currencyCode,
    },
  };
}

function extractEscapedRscField(chunk: string, key: string): string | null {
  const escaped = chunk.match(
    new RegExp(`"${key}\\\\":\\\\"([^\\\\]*)\\\\"`)
  )?.[1];
  if (escaped != null && escaped !== "") return escaped;
  const raw = chunk.match(new RegExp(`"${key}\\\\":([^,}\\]]+)`))?.[1];
  return raw?.replace(/^"|"$/g, "").trim() || null;
}

/**
 * App Router RSC (`self.__next_f`) gömülü villa kartı.
 * villareyonu.com PriceList/Availability `id` (ör. 4390) kullanır; RoutingId (1036) değil.
 * VC-/VR- evkodu ve Flight `[0,"…"]` / HTML-entity payload desteklenir.
 */
export function extractRscVillaApiEntity(
  html: string
): ReturnType<typeof extractVillaApiEntity> {
  const normalized = normalizeRscHtml(html);
  let marker = normalized.search(/"evkodu"\s*:\s*(?:\[\s*0\s*,\s*)?"(?:VR|VC)-/i);
  let source = normalized;
  if (marker < 0) {
    marker = html.search(/evkodu\\":\\"(?:VR|VC)-/i);
    if (marker < 0) return null;
    source = html;
  }

  const chunk = source.slice(Math.max(0, marker - 25000), marker + 6000);
  const routingId = extractRoutingField(chunk, "RoutingId");
  const flightIds = [
    ...chunk.matchAll(/"id"\s*:\s*\[\s*0\s*,\s*"(\d+)"\s*\]/g),
  ].map((match) => match[1]!);
  const escapedIds = [...chunk.matchAll(/"id\\":\\"(\d+)\\"/g)].map(
    (match) => match[1]!
  );
  const ids = flightIds.length > 0 ? flightIds : escapedIds;
  const entityId =
    ids.find((id) => id !== routingId) ??
    extractRoutingField(chunk, "id") ??
    routingId;
  if (!entityId || !/^\d+$/.test(entityId)) return null;

  const hasarRaw = extractRoutingField(chunk, "hasar");
  const damageDeposit = hasarRaw
    ? Number(String(hasarRaw).replace(/[^\d.]/g, ""))
    : NaN;
  const depozito = extractRoutingField(chunk, "depozito");
  const symbol = extractRoutingField(chunk, "Symbol") ?? "₺";
  const currencyCode =
    extractRoutingField(chunk, "CurrencyCode") ??
    extractRoutingField(chunk, "FromCurrencyCode") ??
    "TRY";

  return {
    entityId,
    title:
      extractRoutingField(chunk, "baslik") ??
      extractRoutingField(chunk, "kisa_icerik"),
    symbol,
    currencyCode,
    damageDeposit:
      Number.isFinite(damageDeposit) && damageDeposit > 0
        ? damageDeposit
        : null,
    result: {
      depozito: depozito ?? "",
      hasar: hasarRaw ?? "",
      onOdemeOrani: depozito ?? "",
    },
  };
}

function usesLowercaseApiCurrency(site: VillaApiSiteConfig): boolean {
  return (
    site.hostKey === "villacim" ||
    site.hostKey === "villakilavuzu" ||
    site.hostKey === "myvillacity" ||
    site.hostKey === "mustakilvillam" ||
    site.hostKey === "villapaketi" ||
    site.hostKey === "villaciniz" ||
    site.hostKey === "villayolu" ||
    site.hostKey === "tatilpremium" ||
    site.hostKey === "ovillam" ||
    site.hostKey === "kiralikvillaniz" ||
    site.hostKey === "villaekstra" ||
    site.hostKey === "villareyonu" ||
    site.hostKey === "myworldvilla" ||
    site.hostKey === "hepsivilla" ||
    site.hostKey === "kiralikvilladatatil"
  );
}

function villaApiFamilyStrategy(
  hostKey: VillaApiSiteConfig["hostKey"]
): ScrapedVillaPage["strategy"] {
  switch (hostKey) {
    case "villacim":
    case "tatilpremium":
    case "villapaketi":
    case "villaciniz":
    case "villayolu":
    case "mustakilvillam":
    case "myvillacity":
    case "villakilavuzu":
    case "ovillam":
    case "villaekstra":
    case "villareyonu":
    case "myworldvilla":
    case "hepsivilla":
    case "kiralikvilladatatil":
      return hostKey;
    default:
      return "villavillam";
  }
}

function apiCurrencyParam(
  site: VillaApiSiteConfig,
  symbol: string | null | undefined,
  currencyCode: string | null | undefined
): string {
  const { apiCurrency } = currencyFromVillavillamSymbol(symbol);
  if (usesLowercaseApiCurrency(site)) {
    if (currencyCode === "TRY" || apiCurrency === "TL") return "tl";
    if (apiCurrency === "EUR") return "eur";
    if (apiCurrency === "USD") return "dolar";
    if (apiCurrency === "GBP") return "gbp";
    return "tl";
  }
  return apiCurrency;
}

/** Sayfa HTML engellenince API için: ?entityId=2657 */
function extractEntityIdFromPageUrl(pageUrl: string): string | null {
  try {
    const parsed = new URL(pageUrl);
    for (const key of ["entityId", "EntityId", "id", "villaId", "villa_id"]) {
      const value = parsed.searchParams.get(key)?.trim();
      if (value && /^\d+$/.test(value)) return value;
    }
  } catch {
    return null;
  }
  return null;
}

function parseVillavillamAvailabilityFromResult(
  result: Record<string, unknown>,
  symbol: string | null | undefined
) {
  const candidates: Record<string, unknown>[] = [result];
  for (const key of ["availability", "takvim", "calendar", "musaitlik"]) {
    const nested = result[key];
    if (nested && typeof nested === "object") {
      candidates.push(nested as Record<string, unknown>);
    }
  }

  for (const candidate of candidates) {
    const parsed = parseVillavillamAvailability({
      Symbol: symbol ?? undefined,
      data: candidate,
    });
    if (parsed.occupancyByDateKey.size > 0 || parsed.dailyDateKeys.length > 0) {
      return parsed;
    }
  }

  return null;
}

type VillaApiJsonFetcher = <T>(
  site: VillaApiSiteConfig,
  pathAndQuery: string,
  referer: string
) => Promise<T>;

async function defaultFetchVillaApiJson<T>(
  site: VillaApiSiteConfig,
  pathAndQuery: string,
  referer: string
): Promise<T> {
  const response = await scrapeHttpFetch(`${site.apiHost}${pathAndQuery}`, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/json, text/plain, */*",
      Origin: site.origin,
      Referer: referer,
      "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
      "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-site",
    },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Villa API ${response.status}: ${pathAndQuery}`);
  }
  return (await response.json()) as T;
}

let villaApiJsonFetcher: VillaApiJsonFetcher = defaultFetchVillaApiJson;

async function fetchVillaApiJson<T>(
  site: VillaApiSiteConfig,
  pathAndQuery: string,
  referer: string
): Promise<T> {
  return villaApiJsonFetcher<T>(site, pathAndQuery, referer);
}

async function withVillaApiJsonFetcher<T>(
  fetcher: VillaApiJsonFetcher,
  fn: () => Promise<T>
): Promise<T> {
  const previous = villaApiJsonFetcher;
  villaApiJsonFetcher = fetcher;
  try {
    return await fn();
  } finally {
    villaApiJsonFetcher = previous;
  }
}

/** Cloudflare 403 vb. için Chromium oturumuyla villa API ailesi scrape. */
async function scrapeVillaApiViaPlaywright(
  pageUrl: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  warnings.push(
    hasExternalScrapeProxy()
      ? "Playwright yedek yol (Cloudflare/bot engeli, EXTERNAL_SCRAPE_PROXY)"
      : "Playwright yedek yol (Cloudflare/bot engeli)"
  );
  return withVillaBrowserSession(pageUrl, async ({ html, fetchJson }) => {
    if (looksLikeCloudflareChallenge(html)) {
      warnings.push(
        "Playwright sonrası HTML hâlâ challenge görünüyor; API cookie ile denenecek"
      );
    }
    return withVillaApiJsonFetcher(
      async (site, pathAndQuery, referer) =>
        fetchJson(`${site.apiHost}${pathAndQuery}`, referer),
      () => scrapeVillavillamFromPage(pageUrl, html, warnings)
    );
  });
}

/** hepsivilla / kastavillam — sayfa + cal.do takvim aynı Chromium oturumunda. */
async function scrapeHepsivillaViaPlaywright(
  pageUrl: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  warnings.push(
    hasExternalScrapeProxy()
      ? "Hepsivilla Playwright yedek yol (EXTERNAL_SCRAPE_PROXY)"
      : "Hepsivilla Playwright yedek yol"
  );
  return withVillaBrowserSession(pageUrl, async ({ html, fetchText: browserFetch }) => {
    if (looksLikeCloudflareChallenge(html)) {
      warnings.push(
        "Hepsivilla Playwright sonrası HTML hâlâ Cloudflare challenge"
      );
      return null;
    }
    return withPageTextFetcher(browserFetch, () =>
      scrapeHepsivillaFromPage(pageUrl, html, warnings)
    );
  });
}

function villaApiScrapeLooksBlocked(
  page: ScrapedVillaPage | null,
  warnings: string[]
): boolean {
  if (warnings.some((w) => warningDeclaresNoPublishedPrice(w))) {
    return false;
  }
  if (
    warnings.some(
      (w) =>
        isBlockedHttpError(new Error(w)) ||
        /Villa API 403|Sayfa alınamadı \(403\)|PriceList başarısız:.*\b403\b/i.test(
          w
        )
    )
  ) {
    return true;
  }
  if (!page) return true;
  return page.periods.length === 0 && page.occupancyByDateKey.size === 0;
}

/** @deprecated fetchVillaApiJson kullanın */
async function fetchVillavillamJson<T>(
  pathAndQuery: string,
  referer: string
): Promise<T> {
  return fetchVillaApiJson<T>(
    {
      apiHost: VILLAVILLAM_API,
      origin: "https://www.villavillam.com.tr",
      hostKey: "villavillam",
    },
    pathAndQuery,
    referer
  );
}

function parseMinStayFromPriceTexts(
  ...texts: Array<string | null | undefined>
): number | null {
  for (const raw of texts) {
    if (!raw) continue;
    const match = raw
      .replace(/\s+/g, " ")
      .match(/minu?mum\s+(\d+)\s+gece/i);
    if (!match) continue;
    const nights = Number(match[1]);
    if (Number.isFinite(nights) && nights > 0) return nights;
  }
  return null;
}

/**
 * Villavillam API `dailyPrice`/`fiyat` zaten indirimli nihai fiyattır.
 * `oran` ile tekrar indirim uygulanmasın diye liste fiyatına geri çevir.
 * Yuvarlama: calculateDiscountAmounts ile aynı sonucu veren adayı seç
 * (ör. 7249 + %19 → 8950, yalnızca Math.round(7249/0.81)=8949 olmaz).
 */
function reverseVillavillamListPrice(
  discountedPrice: number,
  discount1Rate: number
): number {
  const discounted = Math.round(discountedPrice);
  const factor = 1 - discount1Rate / 100;
  if (!(discounted > 0 && factor > 0 && factor < 1)) return discounted;
  const exact = discounted / factor;
  const seeds = [Math.ceil(exact), Math.round(exact), Math.floor(exact)];
  for (let delta = 0; delta <= 5; delta++) {
    const pool =
      delta === 0
        ? seeds
        : seeds.flatMap((seed) => [seed + delta, seed - delta]);
    for (const candidate of pool) {
      if (!Number.isFinite(candidate) || candidate <= 0) continue;
      const { discountedNightlyPrice } = calculateDiscountAmounts(
        candidate,
        discount1Rate,
        0,
        0
      );
      if (discountedNightlyPrice === discounted) return candidate;
    }
  }
  return Math.round(exact);
}

export function parseVillavillamPriceList(
  rows: unknown[],
  currency: VillaPeriodCurrency,
  damageDeposit: number | null
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const startRaw = String(o.tarih1 ?? "").trim();
    const endRaw = String(o.tarih2 ?? "").trim();
    const startDate = parseIsoLikeDate(startRaw);
    const endDate = parseIsoLikeDate(endRaw);
    if (!startDate || !endDate || compareDates(startDate, endDate) > 0) continue;

    const gece = Number(o.gece);
    const packagePrice = Number(
      typeof o.fiyat === "string" || typeof o.fiyat === "number" ? o.fiyat : NaN
    );
    const daily =
      typeof o.dailyPrice === "number"
        ? o.dailyPrice
        : Number(o.dailyPrice ?? NaN);
    let nightlyPrice =
      Number.isFinite(daily) && daily > 0
        ? daily
        : Number.isFinite(packagePrice) &&
            Number.isFinite(gece) &&
            gece > 0
          ? packagePrice / gece
          : NaN;
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    const oran = Number(o.oran);
    const discount1Rate =
      Number.isFinite(oran) && oran > 0 && oran < 100 ? Math.round(oran) : null;

    // Villavillam `dailyPrice` / `fiyat` zaten indirimli nihai fiyattır.
    // `oran` ile birlikte tekrar indirim uygulanırsa çift kesinti olur
    // (ör. 7249 + %19 → 5872). Liste fiyatına geri çevir.
    if (discount1Rate != null) {
      nightlyPrice = reverseVillavillamListPrice(nightlyPrice, discount1Rate);
    }

    let weeklyPrice: number | undefined =
      Number.isFinite(gece) && gece === 7 && Number.isFinite(packagePrice)
        ? Math.round(packagePrice)
        : undefined;
    if (weeklyPrice != null && discount1Rate != null) {
      weeklyPrice = reverseVillavillamListPrice(weeklyPrice, discount1Rate);
    }

    const cleaningFee = Number(
      o.temizlikFiyat ?? o.temizlikfiyat ?? o.temizlik_fiyat
    );
    const infoCleaning = parseCleaningRuleText(
      typeof o.info === "string" ? o.info : null
    );
    const prepaymentRate = parsePercentRate(
      String(
        o.onOdemeOrani ??
          o.onodemeorani ??
          o.kapora ??
          o.prepaymentRate ??
          ""
      )
    );
    const commissionRate = parsePercentRate(
      String(o.komisyonOrani ?? o.komisyonorani ?? o.komisyon ?? "")
    );
    let cleaningDayCount = positiveInt(
      Number(
        o.temizlikGun ??
          o.temizlikgun ??
          o.temizlikGece ??
          o.temizlikgece ??
          o.cleaningDayCount ??
          NaN
      )
    );
    if (cleaningDayCount == null) {
      cleaningDayCount = infoCleaning.cleaningDayCount;
    }
    const resolvedCleaningFee =
      Number.isFinite(cleaningFee) && cleaningFee > 0
        ? Math.round(cleaningFee)
        : infoCleaning.cleaningFee;
    const resolvedCleaningFeeCurrency =
      Number.isFinite(cleaningFee) && cleaningFee > 0
        ? currency
        : resolvedCleaningFee != null
          ? infoCleaning.cleaningFeeCurrency
          : currency;
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        currency,
        weeklyPrice,
        minStayNights:
          parseMinStayFromPriceTexts(
            typeof o.subTitle === "string" ? o.subTitle : null,
            typeof o.title === "string" ? o.title : null,
            typeof o.info === "string" ? o.info : null
          ) ?? (Number.isFinite(gece) && gece > 0 ? gece : null),
        prepaymentRate,
        commissionRate,
        cleaningDayCount,
        cleaningFee: resolvedCleaningFee,
        cleaningFeeCurrency: resolvedCleaningFeeCurrency,
        damageDeposit,
        damageDepositCurrency: currency,
        discount1Rate,
      })
    );
  }
  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/** Villavillam API ailesi: doluGirisler = giriş gecesi, doluGunler = devam eden dolu geceler. */
export function parseVillavillamAvailability(payload: {
  Symbol?: string;
  data?: Record<string, unknown>;
}): {
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  dailyDateKeys: string[];
  dailyPrices: number[];
  currency: VillaPeriodCurrency;
} {
  const data = payload.data ?? {};
  const { currency } = currencyFromVillavillamSymbol(payload.Symbol);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  const mark = (values: unknown, status: VillaDayOccupancy) => {
    if (!Array.isArray(values)) return;
    for (const raw of values) {
      const key = normalizeLooseDateKey(String(raw ?? ""));
      if (!key) continue;
      occupancyByDateKey.set(key, status);
    }
  };

  mark(data.doluGunler, "BOOKED");
  mark(data.doluGirisler, "BOOKED");
  mark(data.odemeGunler, "OPTION");

  const datesRaw = Array.isArray(data.fiyatlarTarihler)
    ? data.fiyatlarTarihler
    : [];
  const pricesRaw = Array.isArray(data.fiyatlar) ? data.fiyatlar : [];
  const dailyDateKeys: string[] = [];
  const dailyPrices: number[] = [];
  const n = Math.min(datesRaw.length, pricesRaw.length);
  for (let i = 0; i < n; i++) {
    const key = normalizeLooseDateKey(String(datesRaw[i] ?? ""));
    const price = Number(String(pricesRaw[i] ?? "").replace(/[^\d.]/g, ""));
    if (!key || !Number.isFinite(price) || price <= 0) continue;
    dailyDateKeys.push(key);
    dailyPrices.push(price);
  }

  return { occupancyByDateKey, dailyDateKeys, dailyPrices, currency };
}

export async function scrapeVillavillamFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  const site = resolveVillaApiSite(pageUrl);
  if (!site) return null;

  let entity = html.trim() ? extractVillaApiEntity(html) : null;
  if (
    !entity &&
    html.trim() &&
    (site.hostKey === "hepsivilla" ||
      site.hostKey === "villavillam" ||
      site.hostKey === "kiralikvilladatatil")
  ) {
    entity = extractEmbeddedVillaApiEntity(html);
  }
  if (!entity && html.trim() && site.hostKey === "villareyonu") {
    entity = extractRscVillaApiEntity(html);
  }
  if (
    !entity &&
    html.trim() &&
    (site.hostKey === "tatilpremium" ||
      site.hostKey === "villapaketi" ||
      site.hostKey === "villaciniz" ||
      site.hostKey === "villayolu" ||
      site.hostKey === "mustakilvillam" ||
      site.hostKey === "myvillacity" ||
      site.hostKey === "villakilavuzu" ||
      site.hostKey === "ovillam" ||
      site.hostKey === "kiralikvillaniz" ||
      site.hostKey === "kiralikvilladatatil" ||
      site.hostKey === "villaekstra" ||
      site.hostKey === "myworldvilla")
  ) {
    entity = extractTatilpremiumRoutingEntity(html, pageUrl);
  }
  // Flight/RSC evkodu (VR-/VC-) — routingData kaçarsa yedek
  if (
    !entity &&
    html.trim() &&
    (site.hostKey === "villaciniz" ||
      site.hostKey === "villapaketi" ||
      site.hostKey === "villayolu" ||
      site.hostKey === "tatilpremium" ||
      site.hostKey === "villaekstra" ||
      site.hostKey === "mustakilvillam" ||
      site.hostKey === "myvillacity" ||
      site.hostKey === "villakilavuzu" ||
      site.hostKey === "ovillam" ||
      site.hostKey === "kiralikvillaniz" ||
      site.hostKey === "kiralikvilladatatil" ||
      site.hostKey === "myworldvilla")
  ) {
    entity = extractRscVillaApiEntity(html);
  }
  let entityFromUrl = false;
  if (!entity) {
    const entityIdFromUrl = extractEntityIdFromPageUrl(pageUrl);
    if (entityIdFromUrl) {
      entityFromUrl = true;
      entity = {
        entityId: entityIdFromUrl,
        title: null,
        symbol: "₺",
        currencyCode: "TRY",
        damageDeposit: null,
        result: {},
      };
      warnings.push(
        `${site.hostKey}: entityId URL parametresinden alındı (${entityIdFromUrl})`
      );
    }
  }
  if (!entity) {
    warnings.push(
      `${site.hostKey} villa id bulunamadı (__NEXT_DATA__ veya routingData)`
    );
    return null;
  }

  const hasAvailabilityCalendar = (parsed: {
    occupancyByDateKey: Map<string, VillaDayOccupancy>;
    dailyDateKeys: string[];
  } | null): boolean =>
    Boolean(
      parsed &&
        (parsed.occupancyByDateKey.size > 0 || parsed.dailyDateKeys.length > 0)
    );

  const loadPriceAndAvailability = async (entityId: string, currency: string) => {
    let priceRows: unknown[] = [];
    const priceQueries = [
      `/PriceList?id=${encodeURIComponent(entityId)}&currency=${encodeURIComponent(currency)}`,
      `/PriceList?id=${encodeURIComponent(entityId)}&currency=${encodeURIComponent(currency)}&start2=`,
    ];
    for (const query of priceQueries) {
      if (priceRows.length > 0) break;
      try {
        const priceJson = await fetchVillaApiJson<{
          data?: unknown[];
          error?: string;
        }>(site, query, pageUrl);
        priceRows = Array.isArray(priceJson.data) ? priceJson.data : [];
        if (priceRows.length === 0 && priceJson.error) {
          warnings.push(`${site.hostKey} PriceList: ${priceJson.error}`);
        }
      } catch (error) {
        warnings.push(
          error instanceof Error
            ? `${site.hostKey} PriceList başarısız: ${error.message}`
            : `${site.hostKey} PriceList başarısız`
        );
      }
    }

    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    let availability: ReturnType<typeof parseVillavillamAvailability> | null =
      null;
    const availabilityQueries = [
      `/Availability?EntityId=${encodeURIComponent(entityId)}`,
      `/Availability?EntityId=${encodeURIComponent(entityId)}&start2=`,
      `/Availability?EntityId=${encodeURIComponent(entityId)}&currency=${encodeURIComponent(currency)}`,
      `/Availability?EntityId=${encodeURIComponent(entityId)}&start2=&currency=${encodeURIComponent(currency)}`,
    ];
    for (const query of availabilityQueries) {
      if (hasAvailabilityCalendar(availability)) break;
      try {
        const availJson = await fetchVillaApiJson<{
          Symbol?: string;
          data?: Record<string, unknown>;
        }>(site, query, pageUrl);
        availability = parseVillavillamAvailability(availJson);
      } catch {
        // Sonraki parametreyle dene
      }
    }
    return { priceRows, availability };
  };

  let apiCurrency = apiCurrencyParam(
    site,
    entity.symbol,
    entity.currencyCode
  );
  let { currency: symbolCurrency } = currencyFromVillavillamSymbol(
    entity.symbol
  );

  await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
  let { priceRows, availability } = await loadPriceAndAvailability(
    entity.entityId,
    apiCurrency
  );

  // URL entityId yanlış/stale ise sayfa HTML'den doğru id ile bir kez daha dene
  if (
    entityFromUrl &&
    priceRows.length === 0 &&
    !hasAvailabilityCalendar(availability)
  ) {
    try {
      const cleanUrl = (() => {
        const u = new URL(pageUrl);
        for (const key of ["entityId", "EntityId", "id", "villaId", "villa_id"]) {
          u.searchParams.delete(key);
        }
        return `${u.origin}${u.pathname}`;
      })();
      const pageHtml = html.trim() ? html : await fetchText(cleanUrl);
      await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
      let recovered =
        extractVillaApiEntity(pageHtml) ||
        (site.hostKey === "villareyonu"
          ? extractRscVillaApiEntity(pageHtml)
          : null) ||
        extractTatilpremiumRoutingEntity(pageHtml, cleanUrl);
      if (
        recovered?.entityId &&
        recovered.entityId !== entity.entityId
      ) {
        warnings.push(
          `${site.hostKey}: URL entityId=${entity.entityId} boş döndü; sayfadan ${recovered.entityId} ile yeniden denendi`
        );
        entity = recovered;
        entityFromUrl = false;
        apiCurrency = apiCurrencyParam(
          site,
          entity.symbol,
          entity.currencyCode
        );
        symbolCurrency = currencyFromVillavillamSymbol(entity.symbol).currency;
        ({ priceRows, availability } = await loadPriceAndAvailability(
          entity.entityId,
          apiCurrency
        ));
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `${site.hostKey} entityId düzeltme HTML başarısız: ${error.message}`
          : `${site.hostKey} entityId düzeltme HTML başarısız`
      );
    }
  }

  if (!hasAvailabilityCalendar(availability)) {
    availability =
      parseVillavillamAvailabilityFromResult(entity.result, entity.symbol) ??
      availability;
  }

  if (!hasAvailabilityCalendar(availability)) {
    warnings.push(
      `${site.hostKey} Availability API boş döndü; sayfa verisinden müsaitlik okunamadı`
    );
  }

  const currency = availability?.currency ?? symbolCurrency;
  let periods = parseVillavillamPriceList(
    priceRows,
    currency,
    entity.damageDeposit
  );

  const entityMeta = extractVillaApiEntityMeta(entity.result);
  const emptyDefaults: ScrapedVillaPeriodDefaults = {
    prepaymentRate: null,
    commissionRate: null,
    minStayNights: null,
    cleaningDayCount: null,
    cleaningFee: null,
    cleaningFeeCurrency: "TL",
    damageDeposit: null,
    damageDepositCurrency: "TL",
  };

  if (periods.length === 0 && availability) {
    periods = collapseDailyPricesToPeriods(
      availability.dailyDateKeys,
      availability.dailyPrices,
      currency
    ).map((p) => ({
      ...p,
      damageDeposit: entity.damageDeposit ?? p.damageDeposit,
      damageDepositCurrency: currency,
    }));
    if (periods.length > 0) {
      warnings.push(
        `${site.hostKey} dönem listesi boştu; günlük fiyatlardan birleştirildi`
      );
    }
  }

  if (periods.length === 0 && html.trim()) {
    const htmlPeriods = parseHtmlSeasonalNightlyPrices(html, {
      amount: entity.damageDeposit,
      currency,
    });
    if (htmlPeriods.length > 0) {
      periods = htmlPeriods;
      warnings.push(
        `${site.hostKey} PriceList boştu; sayfadaki dönem fiyatları okundu`
      );
    }
  }

  for (const period of periods) {
    applyMetaToPeriod(period, entityMeta, emptyDefaults);
  }

  if (periods.length === 0) {
    const occupancyOnly =
      availability?.occupancyByDateKey ?? new Map<string, VillaDayOccupancy>();
    if (occupancyOnly.size === 0) {
      warnings.push(`${site.hostKey}: fiyat tablosu ve müsaitlik boş`);
      return {
        sourceHost: normalizeHost(new URL(pageUrl).hostname),
        strategy: villaApiFamilyStrategy(site.hostKey),
        pageTitle: entity.title ?? extractPageTitle(html),
        periods: [],
        occupancyByDateKey: new Map(),
        warnings,
      };
    }
    warnings.push(
      `${site.hostKey} fiyat periyodu yok; yalnızca müsaitlik takvimi okundu`
    );
    return {
      sourceHost: normalizeHost(new URL(pageUrl).hostname),
      strategy: villaApiFamilyStrategy(site.hostKey),
      pageTitle: entity.title ?? extractPageTitle(html),
      periods: [],
      occupancyByDateKey: occupancyOnly,
      warnings,
    };
  }

  const occupancyByDateKey =
    availability?.occupancyByDateKey ?? new Map<string, VillaDayOccupancy>();
  if (
    occupancyByDateKey.size === 0 &&
    (availability?.dailyDateKeys.length ?? 0) === 0
  ) {
    warnings.push(
      `${site.hostKey} fiyatları alındı; müsaitlik takvimi bulunamadı (tüm günler boş kabul edildi)`
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: villaApiFamilyStrategy(site.hostKey),
    pageTitle: entity.title ?? extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function parseJsonValueAt(html: string, start: number): unknown | null {
  const open = html[start];
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i]!;
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractEmbeddedJsonField(
  html: string,
  objectMarker: string,
  field: string
): unknown | null {
  const objectPos = html.indexOf(objectMarker);
  if (objectPos === -1) return null;
  const fieldToken = `"${field}":`;
  const fieldPos = html.indexOf(fieldToken, objectPos);
  if (fieldPos === -1) return null;
  let i = fieldPos + fieldToken.length;
  while (i < html.length && /\s/.test(html[i]!)) i++;
  return parseJsonValueAt(html, i);
}

/** Next.js RSC flight payload içindeki kaçışlı JSON ({\"key\":...}). */
function parseFlightEscapedJsonValueAt(
  html: string,
  start: number
): unknown | null {
  const open = html[start];
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  for (let i = start; i < html.length; i++) {
    const ch = html[i]!;
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        const raw = html.slice(start, i + 1);
        const normalized = raw.replace(/\\+"/g, '"');
        try {
          return JSON.parse(normalized);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function findAkdenizvillamEmbeddedFieldStart(
  html: string,
  field: string
): number {
  const markers = [`\\"${field}\\":`, `"${field}":`];
  for (const marker of markers) {
    const pos = html.indexOf(marker);
    if (pos >= 0) {
      let i = pos + marker.length;
      while (i < html.length && /\s/.test(html[i]!)) i++;
      return i;
    }
  }
  return -1;
}

function looksLikeAkdenizvillam(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("akdenizvillam");
  } catch {
    return false;
  }
}

const TATILVILLASI_API_TOKEN_FALLBACK = "X7KpR9sT2wY1zN";

function looksLikeTatilvillasi(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("tatilvillasi");
  } catch {
    return false;
  }
}

function extractTatilvillasiVillaId(
  html: string,
  pageUrl: string
): string | null {
  const fromInitial = html.match(
    /"initialVilla"\s*:\s*\{[\s\S]*?"id"\s*:\s*"(\d+)"/
  )?.[1];
  if (fromInitial) return fromInitial;

  const fromCdn = html.match(/tatilvillasi\.b-cdn\.net\/villa\/(\d+)\//i)?.[1];
  if (fromCdn) return fromCdn;

  const slug = pageUrl.match(
    /\/(?:villalar|kiralik-villalar)\/([^/?#]+)/i
  )?.[1];
  if (slug) {
    const fromSlug = html.match(
      new RegExp(
        `"slug"\\s*:\\s*"${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[\\s\\S]*?"id"\\s*:\\s*"(\\d+)"`,
        "i"
      )
    )?.[1];
    if (fromSlug) return fromSlug;
  }

  return null;
}

function extractTatilvillasiApiToken(html: string): string {
  const fromEscaped = html.match(/token\\?=([A-Za-z0-9]+)/)?.[1];
  if (fromEscaped && fromEscaped.length >= 8) return fromEscaped;
  const fromPlain = html.match(/token=([A-Za-z0-9]+)/)?.[1];
  if (fromPlain && fromPlain.length >= 8) return fromPlain;
  return TATILVILLASI_API_TOKEN_FALLBACK;
}

function parseTatilvillasiPricePayload(payload: unknown): unknown[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];

  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const pricesData = (row as { prices_data?: { json?: unknown } }).prices_data;
    if (Array.isArray(pricesData?.json)) return pricesData.json;
  }
  return [];
}

function parseTatilvillasiAvailabilityPayload(
  payload: unknown
): Record<string, unknown>[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];

  const items: Record<string, unknown>[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const availabilityData = (row as { availability_data?: { json?: unknown } })
      .availability_data;
    if (availabilityData?.json && typeof availabilityData.json === "object") {
      items.push({ json: availabilityData.json });
    }
  }
  return items;
}

function parseTatilvillasiAvailability(
  items: unknown[]
): Map<string, VillaDayOccupancy> {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const today = startOfDay(new Date());

  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const wrapper = raw as Record<string, unknown>;
    const payload =
      wrapper.json && typeof wrapper.json === "object"
        ? (wrapper.json as Record<string, unknown>)
        : wrapper;
    const status = Number(payload.availabilitys_status ?? payload.status ?? 1);
    if (status !== 1) continue;

    const checkIn = parseIsoLikeDate(String(payload.check_in ?? ""));
    const checkOut = parseIsoLikeDate(String(payload.check_out ?? ""));
    if (!checkIn || !checkOut || compareDates(checkIn, checkOut) > 0) continue;
    if (compareDates(checkOut, today) <= 0) continue;

    const cursor = new Date(checkIn);
    while (compareDates(cursor, checkOut) < 0) {
      if (compareDates(cursor, today) >= 0) {
        occupancyByDateKey.set(toDateKey(cursor), "BOOKED");
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return occupancyByDateKey;
}

async function scrapeTatilvillasiFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeTatilvillasi(pageUrl)) return null;

  const villaId = extractTatilvillasiVillaId(html, pageUrl);
  if (!villaId) {
    warnings.push("Tatilvillasi villa kimliği sayfadan okunamadı");
    return null;
  }

  const origin = originFromUrl(pageUrl);
  const token = extractTatilvillasiApiToken(html);
  const referer = pageUrl;

  const pricesPayload = await fetchJson(
    `${origin}/api/prices_function?villas=${encodeURIComponent(villaId)}&token=${encodeURIComponent(token)}`,
    { referer }
  );
  await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);

  const priceRows = parseTatilvillasiPricePayload(pricesPayload);
  const periods = parseAkdenizvillamPriceRows(priceRows);
  if (periods.length === 0) {
    warnings.push("Tatilvillasi fiyat periyotları boş döndü");
    return null;
  }

  let occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  try {
    const availabilityPayload = await fetchJson(
      `${origin}/api/availabilitys_function?villas=${encodeURIComponent(villaId)}&token=${encodeURIComponent(token)}`,
      { referer }
    );
    occupancyByDateKey = parseTatilvillasiAvailability(
      parseTatilvillasiAvailabilityPayload(availabilityPayload)
    );
  } catch {
    warnings.push("Tatilvillasi müsaitlik listesi okunamadı");
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push("Tatilvillasi müsaitlik verisi boş döndü");
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "tatilvillasi",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

export function parseAkdenizvillamPriceRows(
  rows: unknown[],
  defaultDamageDeposit?: number | null
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;

  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const startDate = parseIsoLikeDate(String(o.check_in ?? ""));
    const endDate = parseIsoLikeDate(String(o.check_out ?? ""));
    const rawPrice = Number(o.price);
    if (!startDate || !endDate || compareDates(startDate, endDate) > 0) continue;
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

    // pricing_type: 1 = gecelik, 2 = haftalık (Akdenizvillam / Tatilvillasi).
    const pricingType = Number(o.pricing_type ?? o.pricingType ?? 0);
    const isWeekly = pricingType === 2;
    const nightlyPrice = isWeekly
      ? deriveNightlyFromWeekly(rawPrice)
      : rawPrice;
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;
    const weeklyPrice = isWeekly
      ? rawPrice
      : deriveWeeklyFromNightly(rawPrice);

    const damageDeposit = Number(o.damage_deposit);
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        weeklyPrice,
        currency: "TL",
        minStayNights: Number.isFinite(Number(o.min_stay))
          ? Number(o.min_stay)
          : null,
        damageDeposit:
          Number.isFinite(damageDeposit) && damageDeposit > 0
            ? damageDeposit
            : (defaultDamageDeposit ?? null),
        damageDepositCurrency: "TL",
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

export function parseAkdenizvillamAvailability(
  items: unknown[]
): Map<string, VillaDayOccupancy> {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const wrapper = raw as Record<string, unknown>;
    const payload =
      wrapper.json && typeof wrapper.json === "object"
        ? (wrapper.json as Record<string, unknown>)
        : wrapper;
    const status = Number(payload.availabilitys_status ?? payload.status ?? 1);
    if (status !== 1) continue;

    const checkIn = parseIsoLikeDate(String(payload.check_in ?? ""));
    const checkOut = parseIsoLikeDate(String(payload.check_out ?? ""));
    if (!checkIn || !checkOut) continue;

    const cursor = new Date(checkIn);
    while (compareDates(cursor, checkOut) < 0) {
      occupancyByDateKey.set(toDateKey(cursor), "BOOKED");
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return occupancyByDateKey;
}

function scrapeAkdenizvillamFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeAkdenizvillam(pageUrl)) return null;
  if (!html.includes("prices_data")) return null;

  const priceFieldStart = findAkdenizvillamEmbeddedFieldStart(html, "prices_data");
  const priceWrapper =
    priceFieldStart >= 0
      ? parseFlightEscapedJsonValueAt(html, priceFieldStart)
      : null;
  const priceRows =
    priceWrapper &&
    typeof priceWrapper === "object" &&
    Array.isArray((priceWrapper as { json?: unknown }).json)
      ? ((priceWrapper as { json: unknown[] }).json ?? [])
      : [];

  const periods = parseAkdenizvillamPriceRows(priceRows);

  let occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const availFieldStart = findAkdenizvillamEmbeddedFieldStart(
    html,
    "availabilitys_data"
  );
  if (availFieldStart >= 0) {
    const parsed = parseFlightEscapedJsonValueAt(html, availFieldStart);
    if (Array.isArray(parsed)) {
      occupancyByDateKey = parseAkdenizvillamAvailability(parsed);
    }
  }

  if (periods.length === 0) {
    const agg = html.match(
      /"lowPrice"\s*:\s*"(\d+)"[\s\S]*?"highPrice"\s*:\s*"(\d+)"/i
    );
    if (agg) {
      warnings.push(
        "Akdenizvillam periyot listesi okunamadı; schema.org min-max bulundu ancak dönem üretilemedi"
      );
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Akdenizvillam fiyatları alındı; müsaitlik listesi boş veya okunamadı"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "akdenizvillam",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeVillavakti(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("villavakti");
  } catch {
    return false;
  }
}

function extractVillavaktiVillaId(html: string): string | null {
  const patterns = [
    /var\s+villa_id\s*=\s*(\d+)\s*;/i,
    /["']villa_id["']\s*:\s*["']?(\d+)/i,
    /name=["']villa_id["'][^>]*value=["'](\d+)["']/i,
    /villa_id\s*=\s*(\d+)\s*&type=villa_dates/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

/**
 * Villavakti POST /api.php?type=villa_dates yanıtı:
 * entry|release|full|Rentry|Rrelease|pending|hours|...
 * Tarihler `YYYY-M-D` (ay/gün pad’siz) gelebilir.
 */
export function parseVillavaktiDatesResponse(
  body: string
): Map<string, VillaDayOccupancy> {
  const parts = body.split("|");
  const map = new Map<string, VillaDayOccupancy>();

  const mark = (keys: string[], status: VillaDayOccupancy) => {
    for (const key of keys) {
      if (status === "OPTION" && map.get(key) === "BOOKED") continue;
      if (status === "BOOKED") map.set(key, "BOOKED");
      else if (!map.has(key) || map.get(key) !== "BOOKED") map.set(key, status);
    }
  };

  // Check-in gecesi + ara dolu geceler BOOKED; çıkış sabahı boş bırakılır.
  mark(parseCsvDateKeys(parts[0] ?? ""), "BOOKED");
  mark(parseCsvDateKeys(parts[2] ?? ""), "BOOKED");
  mark(parseCsvDateKeys(parts[5] ?? ""), "OPTION");

  return map;
}

function parseVillavaktiDateRange(
  raw: string
): { start: Date; end: Date } | null {
  const text = decodeHtmlEntities(raw)
    .replace(/\u00a0/g, " ")
    .replace(/\t/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = text.split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;

  const end = parseTurkishLongDate(parts[1]!);
  if (!end) return null;
  const endYear = end.getFullYear();

  let start = parseTurkishLongDate(parts[0]!);
  if (!start) {
    const shortStart = parts[0]!.match(/^(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]+)$/u);
    if (!shortStart) return null;
    start = parseTurkishLongDate(`${shortStart[1]} ${shortStart[2]} ${endYear}`);
  }
  if (!start || compareDates(start, end) > 0) return null;
  return { start, end };
}

export function parseVillavaktiPeriods(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const re =
    /<div class="Villa_detay-price-item col-12"(?! pricecolumtitle)[^>]*>([\s\S]*?)<\/div>/gi;
  let match: RegExpExecArray | null;
  let sourceId = 1;

  while ((match = re.exec(html)) !== null) {
    const block = match[0] ?? "";
    const rangeText = block.match(/<strong>([^<]+)<\/strong>/i)?.[1]?.trim();
    if (!rangeText || !/\d{4}/.test(rangeText)) continue;
    const range = parseVillavaktiDateRange(rangeText);
    if (!range) continue;

    const priceTexts = [
      ...block.matchAll(/Villa_detay-price-item-cash">([^<]+)</gi),
    ].map((m) => m[1]?.trim() ?? "");
    const nightlyRaw = priceTexts[0] ?? "";
    if (!nightlyRaw) continue;

    const currencyMatch = nightlyRaw.match(/(TL|₺|EUR|€|USD|\$|GBP|£)/i);
    const currency = mapCurrencyCode(currencyMatch?.[1]);
    const nightlyPrice = Math.round(
      parseLocalizedMoney(nightlyRaw.replace(/[^\d,.\s]/g, ""))
    );
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    const weeklyRaw = priceTexts[1] ?? "";
    const weeklyPrice = weeklyRaw
      ? Math.round(parseLocalizedMoney(weeklyRaw.replace(/[^\d,.\s]/g, "")))
      : null;
    const minStayNights = Number(
      block.match(/Minimum\s+Kiralama\s*:\s*(\d+)/i)?.[1] ?? ""
    );

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        currency,
        weeklyPrice:
          weeklyPrice && Number.isFinite(weeklyPrice) ? weeklyPrice : null,
        minStayNights: Number.isFinite(minStayNights) ? minStayNights : null,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency: damageDeposit?.currency ?? currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

async function scrapeVillavaktiFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeVillavakti(pageUrl)) return null;
  if (!html.includes("Villa_detay-price-item")) return null;

  const deposit = extractDamageDeposit(html);
  const periods = parseVillavaktiPeriods(html, deposit);
  if (periods.length === 0) return null;

  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const villaId = extractVillavaktiVillaId(html);

  if (villaId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    try {
      const origin = originFromUrl(pageUrl);
      const body = await fetchText(`${origin}/api.php`, {
        method: "POST",
        body: `villa_id=${encodeURIComponent(villaId)}&type=villa_dates`,
        referer: pageUrl,
      });
      if (body.includes("|")) {
        const occ = parseVillavaktiDatesResponse(body);
        for (const [key, value] of occ) occupancyByDateKey.set(key, value);
      } else {
        warnings.push("Villavakti takvim yanıtı beklenen formatta değil");
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Villavakti müsaitlik AJAX başarısız: ${error.message}`
          : "Villavakti müsaitlik AJAX başarısız"
      );
    }
  } else {
    warnings.push("Villavakti takvim villa_id bulunamadı");
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Villavakti fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "villavakti",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

const PRODUCT_DETAIL_RSC_HOSTS = [
  "villaciniz",
  "villapaketi",
  "villayolu",
];

function looksLikeProductDetailRsc(pageUrl: string, html: string): boolean {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (!PRODUCT_DETAIL_RSC_HOSTS.some((h) => host.includes(h))) return false;
    return html.includes("self.__next_f") && html.includes("RoutingId");
  } catch {
    return false;
  }
}

function extractProductDetailRscPriceRange(html: string): {
  low: number;
  high: number;
  currency: VillaPeriodCurrency;
  damageDeposit: number | null;
} | null {
  const routingMatch = html.match(/RoutingId\\":\\"(\d+)\\"/);
  const routingId = routingMatch?.[1];
  if (routingId) {
    const marker = `RoutingId\\":\\"${routingId}\\"`;
    const idx = html.indexOf(marker);
    if (idx >= 0) {
      const chunk = html.slice(Math.max(0, idx - 35000), idx + 100);
      const minmax = chunk.match(
        /minfiyat\\":\\"([^\\]+)\\",\\"maxfiyat\\":\\"([^\\]+)/
      );
      const hasar = chunk.match(/hasar\\":\\"([^\\]+)/)?.[1];
      if (minmax) {
        const low = Math.round(parseLocalizedMoney(minmax[1]!));
        const high = Math.round(parseLocalizedMoney(minmax[2]!));
        if (low > 0 && high >= low) {
          return {
            low,
            high,
            currency: "TL",
            damageDeposit: hasar
              ? Math.round(parseLocalizedMoney(hasar))
              : null,
          };
        }
      }
    }
  }

  const minOnly = html.match(/minfiyat\\":\\"([^\\]+)\\"/);
  if (minOnly) {
    const low = Math.round(parseLocalizedMoney(minOnly[1]!));
    const highRaw = html.match(/maxfiyat\\":\\"([^\\]+)\\"/)?.[1];
    const high = highRaw ? Math.round(parseLocalizedMoney(highRaw)) : low;
    const hasar = html.match(/hasar\\":\\"([^\\]+)\\"/)?.[1];
    if (low > 0 && high >= low) {
      return {
        low,
        high,
        currency: "TL",
        damageDeposit: hasar
          ? Math.round(parseLocalizedMoney(hasar))
          : null,
      };
    }
  }

  const range = extractYazlikcimPriceRange(html);
  if (!range) return null;
  return {
    low: range.low,
    high: range.high,
    currency: range.currency,
    damageDeposit: null,
  };
}

function buildMinMaxSeasonPeriods(
  low: number,
  high: number,
  currency: VillaPeriodCurrency,
  damageDeposit?: number | null
): MappedVillaPricePeriod[] {
  const mid = Math.round((low + high) / 2);
  const tierPrice: Record<"low" | "mid" | "high", number> = {
    low,
    mid,
    high,
  };
  const monthTier = (month: number): "low" | "mid" | "high" => {
    if (month === 7 || month === 8) return "high";
    if (month >= 5 && month <= 10) return "mid";
    return "low";
  };

  const nowYear = new Date().getFullYear();
  const periods: MappedVillaPricePeriod[] = [];
  let sourceId = 1;

  for (const year of [nowYear, nowYear + 1]) {
    let runTier: "low" | "mid" | "high" | null = null;
    let runStartMonth = 1;

    const flushRun = (endMonth: number) => {
      if (!runTier) return;
      periods.push(
        buildMappedPeriod({
          sourceId: sourceId++,
          startDate: startOfDay(new Date(year, runStartMonth - 1, 1)),
          endDate: lastDayOfMonth(year, endMonth),
          nightlyPrice: tierPrice[runTier],
          currency,
          damageDeposit: damageDeposit ?? null,
          damageDepositCurrency: currency,
        })
      );
      runTier = null;
    };

    for (let month = 1; month <= 12; month++) {
      const tier = monthTier(month);
      if (runTier === tier) continue;
      if (runTier) flushRun(month - 1);
      runTier = tier;
      runStartMonth = month;
    }
    if (runTier) flushRun(12);
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function labirentPlain(html: string): string {
  return decodeHtmlEntities(html.replace(/\\+"/g, '"').replace(/\\n/g, " "));
}

function parseLabirentDate(raw: string): Date | null {
  const dmy = raw.trim().match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmy) return parseDateKey(`${dmy[3]}-${dmy[2]}-${dmy[1]}`);
  return parseIsoLikeDate(raw);
}

/** labirentfethiye.com — App Router RSC içindeki prices + bookedRanges. */
export function scrapeLabirentFethiyeFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  let host = "";
  try {
    host = normalizeHost(new URL(pageUrl).hostname);
  } catch {
    return null;
  }
  if (!host.includes("labirentfethiye")) return null;

  const plain = labirentPlain(html);
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;
  const priceRe =
    /"startDate"\s*:\s*"(\d{2}-\d{2}-\d{4})"\s*,\s*"endDate"\s*:\s*"(\d{2}-\d{2}-\d{4})"\s*,\s*"price"\s*:\s*(\d+)/g;
  for (const match of plain.matchAll(priceRe)) {
    const startDate = parseLabirentDate(match[1] ?? "");
    const endDate = parseLabirentDate(match[2] ?? "");
    const nightlyPrice = Number(match[3]);
    if (!startDate || !endDate || !Number.isFinite(nightlyPrice) || nightlyPrice <= 0) {
      continue;
    }
    if (compareDates(startDate, endDate) > 0) continue;
    const key = `${toDateKey(startDate)}_${toDateKey(endDate)}_${nightlyPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        currency: "TL",
      })
    );
  }
  if (periods.length === 0) return null;

  const feeHit = plain.match(/temizlik\s*[üu]cret/i);
  const feeWindow =
    feeHit?.index != null
      ? plain.slice(Math.max(0, feeHit.index - 180), feeHit.index + 60)
      : "";
  const cleaning = parseCleaningRuleText(feeWindow);
  if (cleaning.cleaningFee != null || cleaning.cleaningDayCount != null) {
    for (const period of periods) {
      period.cleaningFee = cleaning.cleaningFee;
      period.cleaningFeeCurrency = cleaning.cleaningFeeCurrency;
      period.cleaningDayCount = cleaning.cleaningDayCount;
    }
  }

  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const rangeRe =
    /"checkIn"\s*:\s*"(\d{4}-\d{2}-\d{2})"\s*,\s*"checkOut"\s*:\s*"(\d{4}-\d{2}-\d{2})"\s*,\s*"reservationStatusType"\s*:\s*(\d+)/g;
  for (const match of plain.matchAll(rangeRe)) {
    const start = parseIsoLikeDate(match[1] ?? "");
    const end = parseIsoLikeDate(match[2] ?? "");
    if (!start || !end || compareDates(start, end) >= 0) continue;
    const status = Number(match[3]) === 2 ? "OPTION" : "BOOKED";
    const cursor = new Date(start);
    while (compareDates(cursor, end) < 0) {
      occupancyByDateKey.set(toDateKey(cursor), status);
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  if (occupancyByDateKey.size === 0) {
    warnings.push("Labirent: fiyatlar alındı; dolu gün bulunamadı");
  }

  return {
    sourceHost: host,
    strategy: "labirent",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function scrapeProductDetailRscFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeProductDetailRsc(pageUrl, html)) return null;

  const range = extractProductDetailRscPriceRange(html);
  if (!range) return null;
  // Tek bir min=max fiyatından 2 yıllık sahte sezon uydurma (ör. tüm 2027 = düşük sezon).
  if (range.low === range.high) return null;

  const periods = buildMinMaxSeasonPeriods(
    range.low,
    range.high,
    range.currency,
    range.damageDeposit
  );
  if (periods.length === 0) return null;

  warnings.push(
    "Ürün detay sayfasında sezon listesi yoktu; min-max fiyattan tahmini periyot oluşturuldu"
  );
  warnings.push(
    "Müsaitlik takvimi bu sitede otomatik okunamadı; yalnızca fiyat periyotları aktarıldı"
  );

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "product_detail_rsc",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey: new Map(),
    warnings,
  };
}

function looksLikeHepsivillaHost(pageUrl: string): boolean {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    return host.includes("hepsivilla") || host.includes("kastavillam");
  } catch {
    return false;
  }
}

function looksLikeHepsivilla(pageUrl: string, html: string): boolean {
  if (looksLikeHepsivillaHost(pageUrl)) return true;
  return (
    (html.includes('class="pb price_block"') ||
      /class=["'][^"']*\bprice_block\b/.test(html)) &&
    html.includes("url_ajax_cal")
  );
}

function hostPrefersBrowserFallback(pageUrl: string): boolean {
  return looksLikeVillaApiSite(pageUrl) || looksLikeHepsivillaHost(pageUrl);
}

function extractHepsivillaCalendarItemId(html: string): string | null {
  const fromJs = html.match(/\bid_item\s*=\s*["']?(\d+)/)?.[1];
  if (fromJs) return fromJs;
  return (
    html.match(/name=["']pid["'][^>]*value=["'](\d+)["']/i)?.[1] ??
    html.match(/value=["'](\d+)["'][^>]*name=["']pid["']/i)?.[1] ??
    html.match(/name=["']id["'][^>]*value=["'](\d+)["']/i)?.[1] ??
    null
  );
}

function extractHepsivillaCalendarUrl(html: string, pageUrl: string): string {
  const fromJs = html.match(/\burl_ajax_cal\s*=\s*["']([^"']+)["']/)?.[1];
  if (fromJs) {
    return fromJs.startsWith("http")
      ? fromJs
      : `${originFromUrl(pageUrl)}${fromJs.startsWith("/") ? "" : "/"}${fromJs}`;
  }
  return `${originFromUrl(pageUrl)}/ajax/cal.do`;
}

function parseHepsivillaDateRange(raw: string): { start: Date; end: Date } | null {
  const text = decodeHtmlEntities(raw)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = text.split(/\s*[-–—~]\s*/);
  if (parts.length !== 2) return null;
  const start = parseTurkishLongDate(parts[0]!);
  const end = parseTurkishLongDate(parts[1]!);
  if (!start || !end || compareDates(start, end) > 0) return null;
  return { start, end };
}

/** hepsivilla / kastavillam — `.pb.price_block` veya `li.price_block` (data-day1 + tarih aralığı). */
export function parseHepsivillaPriceBlocks(
  html: string,
  damageDeposit?: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  const periods: MappedVillaPricePeriod[] = [];
  const blockRe =
    /<(?:div|li)\b([^>]*\bprice_block\b[^>]*)>[\s\S]*?<span class="(?:ty|dt)">([\s\S]*?)<\/span>[\s\S]*?<span class="(?:tv|pr)">([\s\S]*?)<\/span>/gi;
  let match: RegExpExecArray | null;
  let sourceId = 1;

  while ((match = blockRe.exec(html)) !== null) {
    const attrs = match[1] ?? "";
    const rangeText = stripTags(match[2] ?? "");
    const range = parseHepsivillaDateRange(rangeText);
    if (!range) continue;

    const nightlyRaw =
      attrs.match(/data-day1=["']([^"']+)["']/i)?.[1] ??
      stripTags(match[3] ?? "");
    const weeklyRaw = attrs.match(/data-week1=["']([^"']+)["']/i)?.[1];
    const nightlyParsed = parseMoneyWithCurrency(nightlyRaw);
    const weeklyParsed = weeklyRaw
      ? parseMoneyWithCurrency(weeklyRaw)
      : { amount: null, currency: nightlyParsed.currency };

    if (!nightlyParsed.amount || nightlyParsed.amount <= 0) continue;

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice: nightlyParsed.amount,
        currency: nightlyParsed.currency,
        weeklyPrice: weeklyParsed.amount,
        damageDeposit: damageDeposit?.amount ?? null,
        damageDepositCurrency:
          damageDeposit?.currency ?? nightlyParsed.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

export type ParsedHepsivillaCalendarOccupancy = {
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  checkInDateKeys: Set<string>;
};

/**
 * hepsivilla.com `/ajax/cal.do` HTML — `booked` / `onhold` / `inout` sınıfları.
 * `inout` = aynı gün çıkış+giriş → BOOKED + giriş işareti (turnover).
 */
export function parseHepsivillaCalendarOccupancy(
  html: string
): ParsedHepsivillaCalendarOccupancy {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const liRe = /<li\b([^>]*)\bid=["'](\d{4}-\d{2}-\d{2})["']([^>]*)>/gi;
  let match: RegExpExecArray | null;

  while ((match = liRe.exec(html)) !== null) {
    const attrs = `${match[1] ?? ""} ${match[3] ?? ""}`;
    const key = match[2]!;
    const classMatch = attrs.match(/\bclass=["']([^"']+)["']/i)?.[1] ?? "";
    const classes = classMatch.split(/\s+/).filter(Boolean);

    const isInout = classes.some(
      (c) => c === "inout" || c === "giriscikis" || c === "checkinout"
    );
    const isFullBooked = classes.some(
      (c) => c === "booked" || c === "bg_redish"
    );
    const isFullOption = classes.some(
      (c) =>
        c === "onhold" ||
        c === "bg_dark_yellow" ||
        c === "booked_pr"
    );
    const isPartial = classes.some((c) =>
      /^(booked_am|booked_pm|onhold_am|onhold_pm)$/.test(c)
    );

    // Aynı gün çıkış+giriş: gece yeni konuğa aittir (BOOKED + check-in).
    if (isInout) {
      occupancyByDateKey.set(key, "BOOKED");
      checkInDateKeys.add(key);
      continue;
    }

    if (isPartial && !isFullBooked && !isFullOption) continue;

    if (isFullBooked) {
      occupancyByDateKey.set(key, "BOOKED");
    } else if (isFullOption) {
      if (
        !occupancyByDateKey.has(key) ||
        occupancyByDateKey.get(key) !== "BOOKED"
      ) {
        occupancyByDateKey.set(key, "OPTION");
      }
    }
  }

  return { occupancyByDateKey, checkInDateKeys };
}

async function fetchHepsivillaCalendarOccupancy(
  pageUrl: string,
  html: string,
  itemId: string,
  warnings: string[]
): Promise<ParsedHepsivillaCalendarOccupancy> {
  const calBase = extractHepsivillaCalendarUrl(html, pageUrl);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const today = startOfDay(new Date());
  let year = today.getFullYear();
  let month = today.getMonth() + 1;

  for (let i = 0; i < 24; i++) {
    if (i > 0) await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    const url = `${calBase}?id_item=${encodeURIComponent(itemId)}&month=${month}&year=${year}&lang=tr&t=${Date.now()}`;
    try {
      const calHtml = await fetchText(url, { referer: pageUrl });
      const parsed = parseHepsivillaCalendarOccupancy(calHtml);
      for (const [key, value] of parsed.occupancyByDateKey) {
        const existing = occupancyByDateKey.get(key);
        if (value === "BOOKED" || existing !== "BOOKED") {
          occupancyByDateKey.set(key, value);
        }
      }
      for (const key of parsed.checkInDateKeys) {
        checkInDateKeys.add(key);
      }
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Hepsivilla takvim ${year}-${String(month).padStart(2, "0")} alınamadı: ${error.message}`
          : `Hepsivilla takvim ${year}-${String(month).padStart(2, "0")} alınamadı`
      );
    }
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return { occupancyByDateKey, checkInDateKeys };
}

async function scrapeHepsivillaFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeHepsivilla(pageUrl, html)) return null;

  const deposit = extractDamageDeposit(html);
  const periods = parseHepsivillaPriceBlocks(html, deposit);
  const itemId = extractHepsivillaCalendarItemId(html);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();

  if (itemId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    const parsed = await fetchHepsivillaCalendarOccupancy(
      pageUrl,
      html,
      itemId,
      warnings
    );
    for (const [key, value] of parsed.occupancyByDateKey) {
      occupancyByDateKey.set(key, value);
    }
    for (const key of parsed.checkInDateKeys) {
      checkInDateKeys.add(key);
    }
  } else {
    warnings.push("Hepsivilla takvim id_item bulunamadı");
  }

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push("Hepsivilla takvim okundu ancak price_block bulunamadı");
      return {
        sourceHost: normalizeHost(new URL(pageUrl).hostname),
        strategy: "hepsivilla",
        pageTitle: extractPageTitle(html),
        periods: [],
        occupancyByDateKey,
        checkInDateKeys,
        warnings,
      };
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Hepsivilla fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "hepsivilla",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    checkInDateKeys,
    warnings,
  };
}

function looksLikeElitvillam(pageUrl: string, html: string): boolean {
  try {
    if (normalizeHost(new URL(pageUrl).hostname).includes("elitvillam")) {
      return true;
    }
  } catch {
    return false;
  }
  return (
    html.includes("url_ajax_cal") &&
    html.includes('id="fiyatlar"') &&
    /\bid_item\s*=\s*["']?\d+/.test(html) &&
    !html.includes('class="pb price_block"')
  );
}

/** cal.do HTML — `data-p` gecelik fiyat (haftalık / 7). */
export function parseElitvillamCalendarDayPrices(html: string): {
  dateKeys: string[];
  prices: number[];
} {
  const dateKeys: string[] = [];
  const prices: number[] = [];
  const liRe = /<li\b([^>]*)\bid=["'](\d{4}-\d{2}-\d{2})["']([^>]*)>/gi;
  let match: RegExpExecArray | null;

  while ((match = liRe.exec(html)) !== null) {
    const attrs = `${match[1] ?? ""} ${match[3] ?? ""}`;
    const key = match[2]!;
    const priceRaw = attrs.match(/\bdata-p=["']([^"']+)["']/i)?.[1];
    if (!priceRaw) continue;
    const price = Number(String(priceRaw).replace(",", "."));
    if (!Number.isFinite(price) || price <= 0) continue;
    dateKeys.push(key);
    prices.push(Math.round(price));
  }

  return { dateKeys, prices };
}

/**
 * Sayfadaki aylık `.pb` blokları — `id="m4"`…`m12` haftalık TL;
 * gecelik = haftalık / 7.
 */
export function parseElitvillamMonthlyPriceBlocks(
  html: string,
  yearHint?: number
): MappedVillaPricePeriod[] {
  const yearMatch = html.match(/Fiyatlar\s+(\d{4})\s+y[ıi]l/i);
  const year =
    yearHint ??
    (yearMatch ? Number(yearMatch[1]) : new Date().getFullYear());
  if (!Number.isFinite(year) || year < 2000) return [];

  const deposit = extractDamageDeposit(html);
  const minStayNights = extractElitvillamMinStayNights(html);
  const periods: MappedVillaPricePeriod[] = [];
  const monthPriceRe =
    /<span class="tv"\s+id="m(\d{1,2})"[^>]*>([\s\S]*?)<\/span>/gi;
  let match: RegExpExecArray | null;
  let sourceId = 1;

  while ((match = monthPriceRe.exec(html)) !== null) {
    const month = Number(match[1]);
    if (!Number.isFinite(month) || month < 1 || month > 12) continue;

    const weeklyParsed = parseMoneyWithCurrency(stripTags(match[2] ?? ""));
    if (!weeklyParsed.amount || weeklyParsed.amount <= 0) continue;
    const nightly = Math.round(weeklyParsed.amount / 7);
    if (nightly <= 0) continue;

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0);
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice: nightly,
        currency: weeklyParsed.currency,
        weeklyPrice: weeklyParsed.amount,
        minStayNights,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

async function scrapeElitvillamFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeElitvillam(pageUrl, html)) return null;

  const deposit = extractDamageDeposit(html);
  const minStayNights = extractElitvillamMinStayNights(html);
  const itemId = extractHepsivillaCalendarItemId(html);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const dateKeys: string[] = [];
  const prices: number[] = [];

  if (itemId) {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    const calBase = extractHepsivillaCalendarUrl(html, pageUrl);
    const today = startOfDay(new Date());
    let year = today.getFullYear();
    let month = today.getMonth() + 1;

    for (let i = 0; i < 24; i++) {
      if (i > 0) await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
      const url = `${calBase}?id_item=${encodeURIComponent(itemId)}&month=${month}&year=${year}&lang=tr&t=${Date.now()}`;
      try {
        const calHtml = await fetchText(url, { referer: pageUrl });
        const parsed = parseHepsivillaCalendarOccupancy(calHtml);
        for (const [key, value] of parsed.occupancyByDateKey) {
          const existing = occupancyByDateKey.get(key);
          if (value === "BOOKED" || existing !== "BOOKED") {
            occupancyByDateKey.set(key, value);
          }
        }
        for (const key of parsed.checkInDateKeys) {
          checkInDateKeys.add(key);
        }
        const dayPrices = parseElitvillamCalendarDayPrices(calHtml);
        for (let j = 0; j < dayPrices.dateKeys.length; j++) {
          dateKeys.push(dayPrices.dateKeys[j]!);
          prices.push(dayPrices.prices[j]!);
        }
      } catch (error) {
        warnings.push(
          error instanceof Error
            ? `Elitvillam takvim ${year}-${String(month).padStart(2, "0")} alınamadı: ${error.message}`
            : `Elitvillam takvim ${year}-${String(month).padStart(2, "0")} alınamadı`
        );
      }
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  } else {
    warnings.push("Elitvillam takvim id_item bulunamadı");
  }

  let periods =
    dateKeys.length > 0
      ? collapseDailyPricesToPeriods(dateKeys, prices, "TL").map((period) => ({
          ...period,
          minStayNights: period.minStayNights ?? minStayNights,
          damageDeposit: deposit.amount ?? period.damageDeposit,
          damageDepositCurrency: deposit.currency,
        }))
      : [];

  if (periods.length === 0) {
    periods = parseElitvillamMonthlyPriceBlocks(html);
    if (periods.length > 0) {
      warnings.push(
        "Elitvillam günlük fiyat (data-p) yok; aylık haftalık fiyat tablosu kullanıldı"
      );
    }
  }

  for (const period of periods) {
    if (period.minStayNights == null) {
      period.minStayNights = minStayNights;
    }
  }

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push("Elitvillam takvim okundu ancak fiyat bulunamadı");
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Elitvillam fiyatları alındı; müsaitlik takvimi okunamadı veya boş"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "elitvillam",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    checkInDateKeys,
    warnings,
  };
}

function looksLikeVillakalkan(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("villakalkan");
  } catch {
    return false;
  }
}

function parseNuxtPayload(html: string): unknown | null {
  const m = html.match(/window\.__NUXT__\s*=([\s\S]*?)<\/script>/);
  if (!m?.[1]) return null;
  const expr = m[1].trim().replace(/;+\s*$/, "");
  try {
    return Function(`"use strict"; return ${expr}`)();
  } catch {
    return null;
  }
}

function parseMoneyWithCurrency(raw: string): {
  amount: number | null;
  currency: VillaPeriodCurrency;
} {
  const text = decodeHtmlEntities(String(raw ?? "")).trim();
  if (!text) return { amount: null, currency: "TL" };
  const currency = mapCurrencyCode(
    text.match(/(TL|EUR|USD|GBP|₺|€|\$|£)/i)?.[1] ?? "TL"
  );
  const digits = text.replace(/[^\d.,]/g, "").trim();
  if (!digits) return { amount: null, currency };
  const amount = positiveInt(Math.round(parseLocalizedMoney(digits)));
  return { amount, currency };
}

/**
 * Villakalkan Nuxt `calendar`: status 1=opsiyon, 2/4=kapalı.
 * dateStatus 2 (yalnızca çıkış günü) overnight BOOKED sayılmaz.
 */
export function parseVillakalkanOccupancy(
  calendar: unknown
): Map<string, VillaDayOccupancy> {
  const occupancy = new Map<string, VillaDayOccupancy>();
  if (!Array.isArray(calendar)) return occupancy;

  for (const raw of calendar) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const statuses = Array.isArray(o.status)
      ? o.status.map((s) => Number(s)).filter((n) => Number.isFinite(n))
      : [];
    if (statuses.includes(3)) continue;

    const dateStatuses = Array.isArray(o.dateStatus)
      ? o.dateStatus.map((s) => Number(s)).filter((n) => Number.isFinite(n))
      : [];
    const isCheckoutOnly =
      dateStatuses.includes(2) &&
      !dateStatuses.includes(0) &&
      !dateStatuses.includes(1);
    if (isCheckoutOnly) continue;

    const datesRaw = o.dates;
    const dateList = Array.isArray(datesRaw)
      ? datesRaw
      : typeof datesRaw === "string"
        ? [datesRaw]
        : [];

    const isBooked = statuses.includes(2) || statuses.includes(4);
    const isOption = statuses.includes(1);
    if (!isBooked && !isOption) continue;

    for (const d of dateList) {
      const key = normalizeLooseDateKey(String(d ?? ""));
      if (!key) continue;
      if (isBooked) {
        occupancy.set(key, "BOOKED");
      } else if (!occupancy.has(key) || occupancy.get(key) !== "BOOKED") {
        occupancy.set(key, "OPTION");
      }
    }
  }

  return occupancy;
}

export function parseVillakalkanPriceList(
  priceList: unknown,
  deposit: { amount: number | null; currency: VillaPeriodCurrency }
): MappedVillaPricePeriod[] {
  if (!Array.isArray(priceList) || priceList.length === 0) return [];

  const dateKeys: string[] = [];
  const prices: number[] = [];
  let currency: VillaPeriodCurrency = deposit.currency;

  const rows: Array<{ key: string; price: number; currency: VillaPeriodCurrency }> =
    [];
  for (const raw of priceList) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const key = normalizeLooseDateKey(String(o.dates ?? ""));
    if (!key) continue;
    const parsed = parseMoneyWithCurrency(String(o.price ?? ""));
    if (!parsed.amount || parsed.amount <= 0) continue;
    rows.push({ key, price: parsed.amount, currency: parsed.currency });
  }

  rows.sort((a, b) => a.key.localeCompare(b.key));
  for (const row of rows) {
    dateKeys.push(row.key);
    prices.push(row.price);
    currency = row.currency;
  }

  return collapseDailyPricesToPeriods(dateKeys, prices, currency).map((p) => ({
    ...p,
    damageDeposit: deposit.amount ?? p.damageDeposit,
    damageDepositCurrency: deposit.currency,
  }));
}

export function scrapeVillakalkanFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeVillakalkan(pageUrl)) return null;

  const nuxt = parseNuxtPayload(html);
  if (!nuxt || typeof nuxt !== "object") {
    warnings.push("Villakalkan window.__NUXT__ okunamadı");
    return null;
  }

  const data0 = (nuxt as { data?: unknown[] }).data?.[0];
  if (!data0 || typeof data0 !== "object") {
    warnings.push("Villakalkan __NUXT__ data[0] yok");
    return null;
  }

  const page = data0 as Record<string, unknown>;
  const componentData =
    page.componentData && typeof page.componentData === "object"
      ? (page.componentData as Record<string, unknown>)
      : null;
  const deposit = parseMoneyWithCurrency(String(page.deposit ?? ""));
  const periods = parseVillakalkanPriceList(page.price_list_1, deposit);
  const occupancyByDateKey = parseVillakalkanOccupancy(page.calendar);

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push(
        "Villakalkan takvim okundu ancak price_list_1 bulunamadı"
      );
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Villakalkan fiyatları alındı; müsaitlik takvimi (calendar) boş"
    );
  }

  const titleFromCd =
    typeof componentData?.name === "string" ? componentData.name.trim() : null;

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "villakalkan",
    pageTitle: titleFromCd || extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeTatilvillamda(pageUrl: string, html: string): boolean {
  const host = normalizeHost(new URL(pageUrl).hostname);
  if (host.includes("tatilvillamda") || host.includes("villamgayrimenkul")) {
    return true;
  }
  return html.includes("fiyat_yazilan_tarihler");
}

function extractEmbeddedJsArray(html: string, varName: string): unknown | null {
  const marker = new RegExp(`(?:var\\s+)?${varName}\\s*=\\s*\\[`);
  const match = marker.exec(html);
  if (!match || match.index == null) return null;

  const start = match.index + match[0].length - 1;
  let depth = 0;
  for (let index = start; index < html.length; index++) {
    const char = html[index];
    if (char === "[") depth++;
    else if (char === "]") {
      depth--;
      if (depth === 0) {
        const expr = html.slice(start, index + 1);
        try {
          return Function(`"use strict"; return ${expr}`)();
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractTatilvillamdaMinStayNights(html: string): number | null {
  const text = stripTags(html);
  const match = text.match(/minimum\s*kiralama\s*:?\s*(\d+)\s*gece/i);
  return match ? positiveInt(Number(match[1])) : null;
}

export function parseTatilvillamdaPeriods(
  html: string
): MappedVillaPricePeriod[] {
  const rows = extractEmbeddedJsArray(html, "fiyat_yazilan_tarihler");
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const deposit = extractDamageDeposit(html);
  const defaultMinStay = extractTatilvillamdaMinStayNights(html);
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  for (const raw of rows) {
    if (!Array.isArray(raw) || raw.length < 3) continue;
    const startKey = normalizeLooseDateKey(String(raw[0] ?? ""));
    const endKey = normalizeLooseDateKey(String(raw[1] ?? ""));
    if (!startKey || !endKey) continue;
    const startDate = parseDateKey(startKey);
    const endDate = parseDateKey(endKey);
    if (!startDate || !endDate || compareDates(startDate, endDate) > 0) continue;

    const nightlyPrice = parseTurkishMoneyAmount(String(raw[2] ?? ""));
    if (!nightlyPrice || nightlyPrice <= 0) continue;

    const rowMinStay = positiveInt(Number(String(raw[3] ?? "").trim()));
    const minStayNights = rowMinStay ?? defaultMinStay;
    const dedupeKey = `${startKey}_${endKey}_${nightlyPrice}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        currency: mapCurrencyCode(String(raw[2] ?? "")),
        minStayNights,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

export function parseTatilvillamdaOccupancy(
  html: string
): Map<string, VillaDayOccupancy> {
  const occupancy = new Map<string, VillaDayOccupancy>();

  const mark = (rawList: unknown, status: VillaDayOccupancy) => {
    if (!Array.isArray(rawList)) return;
    for (const raw of rawList) {
      const key = normalizeLooseDateKey(String(raw ?? ""));
      if (!key) continue;
      occupancy.set(key, status);
    }
  };

  mark(extractEmbeddedJsArray(html, "dolutarihler"), "BOOKED");
  mark(extractEmbeddedJsArray(html, "RezervasyonBekleyenler"), "OPTION");

  return occupancy;
}

function addYearsUtc(date: Date, years: number) {
  const next = new Date(date.getTime());
  next.setUTCFullYear(next.getUTCFullYear() + years);
  return next;
}

function shiftStaleEmbeddedSeasonYear(
  periods: MappedVillaPricePeriod[],
  occupancyByDateKey: Map<string, VillaDayOccupancy>,
  warnings: string[]
) {
  if (periods.length === 0) return;

  const currentYear = new Date().getUTCFullYear();
  const maxEnd = periods.reduce(
    (latest, period) =>
      compareDates(period.endDate, latest) > 0 ? period.endDate : latest,
    periods[0]!.endDate
  );
  const maxYear = maxEnd.getUTCFullYear();
  if (maxYear >= currentYear) return;

  const years = currentYear - maxYear;
  for (const period of periods) {
    period.startDate = addYearsUtc(period.startDate, years);
    period.endDate = addYearsUtc(period.endDate, years);
  }

  const shifted = new Map<string, VillaDayOccupancy>();
  for (const [key, status] of occupancyByDateKey) {
    const date = parseDateKey(key);
    if (!date) continue;
    shifted.set(toDateKey(addYearsUtc(date, years)), status);
  }
  occupancyByDateKey.clear();
  for (const [key, status] of shifted) occupancyByDateKey.set(key, status);

  warnings.push(
    `Sezon tarihleri ${years} yıl ileri alındı (${maxYear} → ${currentYear})`
  );
}

export function scrapeTatilvillamdaFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeTatilvillamda(pageUrl, html)) return null;

  const periods = parseTatilvillamdaPeriods(html);
  const occupancyByDateKey = parseTatilvillamdaOccupancy(html);
  shiftStaleEmbeddedSeasonYear(periods, occupancyByDateKey, warnings);

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push(
        "Takvim okundu ancak fiyat_yazilan_tarihler bulunamadı"
      );
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push("Fiyatlar alındı; dolutarihler takvimi boş");
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "tatilvillamda",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function extractWindowJsValue(html: string, varName: string): unknown | null {
  const marker = `window.${varName}`;
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const eq = html.indexOf("=", idx + marker.length);
  if (eq < 0) return null;
  let pos = eq + 1;
  while (pos < html.length && /\s/.test(html[pos]!)) pos++;
  return parseJsonValueAt(html, pos);
}

type LuxuryvillamDay = {
  price?: number;
  min_night?: number;
  cleaning_price?: number;
  min_cleaning?: number;
  status?: string;
};

function looksLikeLuxuryvillam(pageUrl: string, html: string): boolean {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (host.includes("luxuryvillam")) return true;
  } catch {
    return false;
  }
  return html.includes("window.VILLA_CALENDAR");
}

export function scrapeLuxuryvillamFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeLuxuryvillam(pageUrl, html)) return null;

  const calendarRaw = extractWindowJsValue(html, "VILLA_CALENDAR");
  if (!calendarRaw || typeof calendarRaw !== "object") return null;

  const manualFull = extractWindowJsValue(html, "VILLA_MANUAL_FULL_DATES");
  const prepaymentMatch = html.match(/window\.VILLA_PREPAYMENT\s*=\s*(\d+)/);
  const prepaymentRate = prepaymentMatch
    ? positiveInt(Number(prepaymentMatch[1]))
    : null;
  const deposit = extractDamageDeposit(html);
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  if (Array.isArray(manualFull)) {
    for (const raw of manualFull) {
      const key = normalizeLooseDateKey(String(raw ?? ""));
      if (key) occupancyByDateKey.set(key, "BOOKED");
    }
  }

  const dayMeta = new Map<string, LuxuryvillamDay>();
  const dateKeys: string[] = [];
  const prices: number[] = [];

  for (const [rawDate, rawDay] of Object.entries(
    calendarRaw as Record<string, unknown>
  )) {
    const key = normalizeLooseDateKey(rawDate);
    if (!key) continue;
    const day =
      rawDay && typeof rawDay === "object"
        ? (rawDay as LuxuryvillamDay)
        : ({} as LuxuryvillamDay);
    const price = Number(day.price);
    if (!Number.isFinite(price) || price <= 0) continue;

    dayMeta.set(key, day);
    dateKeys.push(key);
    prices.push(price);

    const status = String(day.status ?? "").toLowerCase();
    if (status === "full" || status === "booked" || status === "dolu") {
      occupancyByDateKey.set(key, "BOOKED");
    }
  }

  if (dateKeys.length === 0) return null;

  const periods = collapseDailyPricesToPeriods(dateKeys, prices, "TL").map(
    (period) => {
      const startKey = toDateKey(period.startDate);
      const meta = dayMeta.get(startKey);
      return {
        ...period,
        minStayNights: positiveInt(Number(meta?.min_night)) ?? period.minStayNights,
        prepaymentRate,
        cleaningFee: positiveInt(Number(meta?.cleaning_price)) ?? period.cleaningFee,
        cleaningFeeCurrency: "TL" as VillaPeriodCurrency,
        cleaningDayCount:
          positiveInt(Number(meta?.min_cleaning)) ?? period.cleaningDayCount,
        damageDeposit: deposit.amount ?? period.damageDeposit,
        damageDepositCurrency: deposit.currency,
      };
    }
  );

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Luxuryvillam fiyatları alındı; dolu gün listesi boş (tüm günler müsait kabul edildi)"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "luxuryvillam",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeKaskavillaPanelFamily(pageUrl: string, html?: string): {
  host: string;
  apiBase: string;
} | null {
  try {
    const host = normalizeHost(new URL(pageUrl).hostname);
    if (host.includes("kaskavilla")) {
      return { host, apiBase: "https://panel.kaskavilla.com" };
    }
    if (host.includes("villaevreni")) {
      return { host, apiBase: "https://panel.villaevreni.com" };
    }
    if (html?.includes("panel.villaevreni.com")) {
      return { host: "villaevreni.com", apiBase: "https://panel.villaevreni.com" };
    }
    return null;
  } catch {
    return null;
  }
}

function looksLikeKaskavilla(pageUrl: string): boolean {
  return looksLikeKaskavillaPanelFamily(pageUrl) != null;
}

function parseKaskavillaDmyDate(raw: string): Date | null {
  const key = normalizeLooseDateKey(raw.trim());
  return key ? parseDateKey(key) : null;
}

type KaskavillaPriceSets = {
  prepaymentRate: number | null;
  commissionRate: number | null;
  cleaningFee: number | null;
  cleaningFeeCurrency: VillaPeriodCurrency;
  damageDeposit: number | null;
  damageDepositCurrency: VillaPeriodCurrency;
  minStayNights: number | null;
};

function parseKaskavillaPriceSets(raw: unknown): KaskavillaPriceSets {
  const o =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const currency = mapCurrencyCode(String(o.vil_currency ?? "TL"));
  return {
    prepaymentRate: positiveInt(Number(o.vil_kaparo)),
    commissionRate: positiveInt(Number(o.vil_komisyon)),
    cleaningFee: positiveInt(Number(o.vil_extra_tem)),
    cleaningFeeCurrency: currency,
    damageDeposit: positiveInt(Number(o.vil_depozito)),
    damageDepositCurrency: currency,
    minStayNights: positiveInt(Number(o.vil_enaz)),
  };
}

export function parseKaskavillaPriceTable(
  priceTable: unknown,
  priceSets: KaskavillaPriceSets
): MappedVillaPricePeriod[] {
  if (!Array.isArray(priceTable) || priceTable.length === 0) return [];

  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  for (const raw of priceTable) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const startDate = parseKaskavillaDmyDate(String(row.fiy_start ?? ""));
    const endDate = parseKaskavillaDmyDate(String(row.fiy_end ?? ""));
    if (!startDate || !endDate || compareDates(startDate, endDate) > 0) continue;

    const priceRaw = row.fiy_fiyat;
    const listedPrice =
      typeof priceRaw === "number"
        ? priceRaw
        : parseTurkishMoneyAmount(String(priceRaw ?? ""));
    if (!listedPrice || listedPrice <= 0) continue;

    const minStayNights =
      positiveInt(Number(row.fiy_enaz)) ?? priceSets.minStayNights;
    const nightlyPrice = listedPrice;
    const weeklyPrice = deriveWeeklyFromNightly(listedPrice);
    if (!nightlyPrice || nightlyPrice <= 0) continue;

    const dedupeKey = `${toDateKey(startDate)}_${toDateKey(endDate)}_${nightlyPrice}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        weeklyPrice,
        currency: priceSets.damageDepositCurrency,
        minStayNights,
        prepaymentRate: priceSets.prepaymentRate,
        commissionRate: priceSets.commissionRate,
        cleaningFee: priceSets.cleaningFee,
        cleaningFeeCurrency: priceSets.cleaningFeeCurrency,
        damageDeposit: priceSets.damageDeposit,
        damageDepositCurrency: priceSets.damageDepositCurrency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function addKaskavillaOccupancyDates(
  occupancy: Map<string, VillaDayOccupancy>,
  dates: unknown,
  status: VillaDayOccupancy
) {
  if (!Array.isArray(dates)) return;
  for (const raw of dates) {
    const key = normalizeLooseDateKey(String(raw ?? ""));
    if (!key) continue;
    if (status === "BOOKED") {
      occupancy.set(key, "BOOKED");
      continue;
    }
    if (!occupancy.has(key) || occupancy.get(key) !== "BOOKED") {
      occupancy.set(key, status);
    }
  }
}

export function parseKaskavillaOccupancyFromPeriyotlar(
  payload: unknown
): Map<string, VillaDayOccupancy> {
  const occupancy = new Map<string, VillaDayOccupancy>();
  if (!payload || typeof payload !== "object") return occupancy;

  const o = payload as Record<string, unknown>;
  addKaskavillaOccupancyDates(occupancy, o.kapali, "BOOKED");
  addKaskavillaOccupancyDates(occupancy, o.kapaliGiris, "BOOKED");
  addKaskavillaOccupancyDates(occupancy, o.ortakKapali, "BOOKED");
  addKaskavillaOccupancyDates(occupancy, o.opsiyon, "OPTION");
  addKaskavillaOccupancyDates(occupancy, o.opsiyonGiris, "OPTION");
  addKaskavillaOccupancyDates(occupancy, o.ortakOpsiyon, "OPTION");

  return occupancy;
}

export async function scrapeKaskavillaFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  const family = looksLikeKaskavillaPanelFamily(pageUrl, html);
  if (!family) return null;

  const nuxt = parseNuxtPayload(html);
  if (!nuxt || typeof nuxt !== "object") {
    warnings.push(`${family.host} window.__NUXT__ okunamadı`);
    return null;
  }

  const data0 = (nuxt as { data?: unknown[] }).data?.[0];
  if (!data0 || typeof data0 !== "object") {
    warnings.push(`${family.host} __NUXT__ data[0] yok`);
    return null;
  }

  const vil = (data0 as { vil?: unknown }).vil;
  if (!vil || typeof vil !== "object") {
    warnings.push(`${family.host} __NUXT__ vil yok`);
    return null;
  }

  const villa = vil as Record<string, unknown>;
  const vilId = positiveInt(Number(villa.id));
  const priceSets = parseKaskavillaPriceSets(villa.price_sets ?? villa.priceSets);
  const priceTable = villa.priceTable ?? villa.price;
  const periods = parseKaskavillaPriceTable(priceTable, priceSets);

  let occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  if (vilId) {
    try {
      await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
      const payload = await fetchJson(
        `${family.apiBase}/frontapi/periyotlar/${vilId}`,
        { referer: pageUrl }
      );
      occupancyByDateKey = parseKaskavillaOccupancyFromPeriyotlar(payload);
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `${family.host} takvim API hatası: ${error.message}`
          : `${family.host} takvim API hatası`
      );
    }
  } else {
    warnings.push(`${family.host} villa id bulunamadı; takvim atlandı`);
  }

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push(
        `${family.host} takvimi okundu ancak priceTable bulunamadı`
      );
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      `${family.host} fiyatları alındı; müsaitlik takvimi boş veya okunamadı`
    );
  }

  const title =
    typeof villa.vil_adi === "string" ? villa.vil_adi.trim() : null;

  const strategy: ScrapedVillaPage["strategy"] = family.host.includes(
    "villaevreni"
  )
    ? "villaevreni"
    : "kaskavilla";

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy,
    pageTitle: title || extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeYazlikvillaci(pageUrl: string, html: string): boolean {
  const host = normalizeHost(new URL(pageUrl).hostname);
  if (host.includes("yazlikvillaci")) return true;
  return (
    html.includes("pricingTable2") &&
    (html.includes("property/re_calculate") ||
      html.includes("'/calendar'") ||
      html.includes('"/calendar"') ||
      html.includes("load(window.location.href + '/calendar')"))
  );
}

function buildYazlikvillaciCalendarUrl(pageUrl: string): string {
  const parsed = new URL(pageUrl.trim());
  const path = parsed.pathname.replace(/\/$/, "");
  return `${parsed.origin}${path}/calendar`;
}

function unixTimestampToDateKey(ts: number): string | null {
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const date = new Date(ts * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return toDateKey(startOfDay(date));
}

function parseYazlikvillaciMoney(raw: string): number {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return NaN;
  return Number(digits);
}

function parseYazlikvillaciCalendarMonth(
  raw: string
): { year: number; month: number } | null {
  const match = raw
    .trim()
    .match(/^([A-Za-zÇĞİÖŞÜçğıöşü]+)\s+(\d{4})$/u);
  if (!match) return null;
  const month = TURKISH_MONTHS[match[1]!.toLocaleLowerCase("tr-TR")];
  const year = Number(match[2]);
  if (!month || !Number.isFinite(year)) return null;
  return { year, month };
}

function looksLikeAkdenizdevilla(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("akdenizdevilla");
  } catch {
    return false;
  }
}

/** akdenizdevilla.com — Gecelik Fiyat / Haftalık dönem kartları */
export function parseAkdenizdevillaPeriods(
  html: string
): MappedVillaPricePeriod[] {
  const deposit = extractDamageDeposit(html);
  const textDeposit =
    deposit.amount ??
    (() => {
      const text = stripTags(html);
      const match = text.match(
        /(?:hasar\s*depozito(?:su)?|girişte)\s[^0-9]{0,80}?(\d[\d.\s]*)\s*(?:₺|TL)\s*depozito/i
      );
      return match?.[1]
        ? positiveInt(parseTurkishMoneyAmount(match[1]))
        : null;
    })();

  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  const blockRe =
    /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})[\s\S]{0,500}?Gecelik\s*Fiyat:\s*₺?\s*([\d.\s]+)[\s\S]{0,200}?Haftalık:\s*₺?\s*([\d.\s]+)/giu;

  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(html)) !== null) {
    const range = parseTurkishDateRange(`${match[1]} - ${match[2]}`);
    if (!range) continue;

    const nightlyPrice = parseTurkishMoneyAmount(match[3] ?? "");
    const weeklyPrice = parseTurkishMoneyAmount(match[4] ?? "");
    if (nightlyPrice == null || nightlyPrice <= 0) continue;

    const lookbehind = html.slice(Math.max(0, match.index - 700), match.index);
    const minStayMatch =
      lookbehind.match(/Min\.?\s*(\d+)\s*Gece/i) ??
      stripTags(match[0]).match(/Min\.?\s*(\d+)\s*Gece/i);
    const minStayNights = minStayMatch ? Number(minStayMatch[1]) : null;

    const key = `${toDateKey(range.start)}_${toDateKey(range.end)}_${nightlyPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        weeklyPrice:
          weeklyPrice != null && weeklyPrice > 0 ? weeklyPrice : null,
        currency: "TL",
        minStayNights,
        damageDeposit: textDeposit,
        damageDepositCurrency: "TL",
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

function scrapeAkdenizdevillaFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeAkdenizdevilla(pageUrl)) return null;
  if (
    !html.includes("calendarBox") ||
    !/Gecelik\s*Fiyat/i.test(html)
  ) {
    return null;
  }

  const periods = parseAkdenizdevillaPeriods(html);
  const occupancyByDateKey = parseYazlikvillaciOccupancy(html);

  if (periods.length === 0 && occupancyByDateKey.size === 0) {
    warnings.push("akdenizdevilla: fiyat/takvim okunamadı");
    return null;
  }
  if (periods.length === 0) {
    warnings.push("akdenizdevilla: dönem fiyatı bulunamadı");
  }
  if (occupancyByDateKey.size === 0) {
    warnings.push("akdenizdevilla: dolu gün bulunamadı");
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "akdenizdevilla",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

/** yazlikvillaci.com.tr — #villaPrices pricingTable2 kartları */
export function parseYazlikvillaciPeriods(
  html: string
): MappedVillaPricePeriod[] {
  const deposit = extractDamageDeposit(html);
  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;

  const chunks = html.split('class="pricingTable2');
  for (let index = 1; index < chunks.length; index += 1) {
    const block = `class="pricingTable2${chunks[index]}`;
    const text = stripTags(block);

    const rangeMatch = text.match(
      /(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})\s*[-–—]\s*(\d{1,2}\s+[A-Za-zÇĞİÖŞÜçğıöşü]+\s+\d{4})/u
    );
    if (!rangeMatch) continue;

    const range = parseTurkishDateRange(
      `${rangeMatch[1]} - ${rangeMatch[2]}`
    );
    if (!range) continue;

    const nightlyMatch = block.match(
      /price-value1[\s\S]*?₺\s*([\d.,]+)[\s\S]*?\/Gecelik/i
    );
    if (!nightlyMatch) continue;
    const nightlyPrice = parseYazlikvillaciMoney(nightlyMatch[1]!);
    if (!Number.isFinite(nightlyPrice) || nightlyPrice <= 0) continue;

    const weeklyMatch = block.match(
      /price-value1[\s\S]*?₺\s*([\d.,]+)[\s\S]*?\/Haftalık/i
    );
    const weeklyPrice = weeklyMatch
      ? parseYazlikvillaciMoney(weeklyMatch[1]!)
      : null;

    const minStayMatch = text.match(
      /Minimum\s*Kiralama:\s*(\d+)\s*Gece/i
    );
    const minStayNights = minStayMatch ? Number(minStayMatch[1]) : null;

    const key = `${toDateKey(range.start)}_${toDateKey(range.end)}_${nightlyPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);

    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate: range.start,
        endDate: range.end,
        nightlyPrice,
        weeklyPrice:
          weeklyPrice != null && Number.isFinite(weeklyPrice) && weeklyPrice > 0
            ? weeklyPrice
            : null,
        currency: "TL",
        minStayNights,
        damageDeposit: deposit.amount,
        damageDepositCurrency: deposit.currency,
      })
    );
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

/** yazlikvillaci /calendar fragment — Dolu günler + günlük fiyatlar */
export function parseYazlikvillaciOccupancy(
  calendarHtml: string
): Map<string, VillaDayOccupancy> {
  const occupancy = new Map<string, VillaDayOccupancy>();
  const boxes = calendarHtml.split(/<div class="calendarBox"/i);

  for (let boxIndex = 1; boxIndex < boxes.length; boxIndex += 1) {
    const block = boxes[boxIndex] ?? "";
    const headerMatch = block.match(/<h4>([^<]+)<\/h4>/i);
    if (!headerMatch) continue;
    const monthCtx = parseYazlikvillaciCalendarMonth(headerMatch[1]!);
    if (!monthCtx) continue;

    const cellRe = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
    let match: RegExpExecArray | null;

    while ((match = cellRe.exec(block)) !== null) {
      const attrs = match[1] ?? "";
      const inner = match[2] ?? "";

      if (
        /\bempty\b/.test(attrs) ||
        /\bdayname\b/.test(attrs) ||
        /\blastday\b/.test(attrs) ||
        /\bclosedays\b/.test(attrs)
      ) {
        continue;
      }

      const idMatch = attrs.match(/\bid=["'](\d+)["']/i);
      let dateKey: string | null = null;
      if (idMatch) {
        dateKey = unixTimestampToDateKey(Number(idMatch[1]));
      } else {
        const dayMatch =
          inner.match(/>(\d{1,2})<br/i) ?? inner.match(/>(\d{1,2})</);
        const day = dayMatch ? Number(dayMatch[1]) : NaN;
        if (Number.isFinite(day) && day >= 1 && day <= 31) {
          dateKey = `${monthCtx.year}-${String(monthCtx.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
      }
      if (!dateKey) continue;

      const title = (
        inner.match(/title=["']([^"']+)["']/i)?.[1] ?? ""
      ).toLocaleLowerCase("tr-TR");

      const isTurnoverDay =
        /\bgiriscikis\b/.test(attrs) ||
        title.includes("giriş çıkış") ||
        title.includes("giris cikis");

      if (isTurnoverDay) {
        // Aynı gün çıkış+giriş: EMPTY kalır; görsel/engel iki dolu blok arası mantığıyla çözülür.
        continue;
      }

      const isBooked =
        (/\bbooked\b/.test(attrs) && !/\bbooked_half/.test(attrs)) ||
        title.includes("dolu");

      if (isBooked) {
        occupancy.set(dateKey, "BOOKED");
      }
    }
  }

  return occupancy;
}

async function scrapeYazlikvillaciFromPage(
  pageUrl: string,
  html: string,
  warnings: string[]
): Promise<ScrapedVillaPage | null> {
  if (!looksLikeYazlikvillaci(pageUrl, html)) return null;

  const periods = parseYazlikvillaciPeriods(html);
  let occupancyByDateKey = new Map<string, VillaDayOccupancy>();

  try {
    await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
    const calendarHtml = await fetchText(buildYazlikvillaciCalendarUrl(pageUrl), {
      referer: pageUrl,
    });
    occupancyByDateKey = parseYazlikvillaciOccupancy(calendarHtml);
  } catch (error) {
    warnings.push(
      error instanceof Error
        ? `Yazlık Villacı takvim alınamadı: ${error.message}`
        : "Yazlık Villacı takvim alınamadı"
    );
  }

  if (periods.length === 0) {
    if (occupancyByDateKey.size > 0) {
      warnings.push(
        "Yazlık Villacı takvimi okundu ancak fiyat kartları bulunamadı"
      );
    }
    return null;
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "Yazlık Villacı fiyatları alındı; müsaitlik takvimi boş veya okunamadı"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "yazlikvillaci",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

/**
 * Public villa sayfasını çeker ve periyot + occupancy döner.
 * dry-run / sync aynı path.
 */
function looksLikeBirvillas(pageUrl: string): boolean {
  try {
    return normalizeHost(new URL(pageUrl).hostname).includes("birvillas");
  } catch {
    return false;
  }
}

function extractBirvillasListingId(pageUrl: string): string | null {
  try {
    const parts = new URL(pageUrl).pathname.split("/").filter(Boolean);
    const idx = parts.findIndex(
      (part) => part === "villa" || part === "listing"
    );
    if (idx < 0) return null;
    const id = parts[idx + 1]?.trim() ?? "";
    return id.length >= 8 ? id : null;
  } catch {
    return null;
  }
}

function decodeNextFlightPayloads(html: string): string {
  const payloads: string[] = [];
  for (const match of html.matchAll(
    /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g
  )) {
    try {
      payloads.push(JSON.parse(`"${match[1]}"`));
    } catch {
      // ignore malformed flight chunk
    }
  }
  return payloads.join("\n");
}

type BirvillasDynamicPeriod = {
  startDate?: string;
  endDate?: string;
  price?: number;
  minimumStay?: number;
  minimumStayForCleaning?: number;
  name?: string;
};

type BirvillasListing = {
  id?: string;
  title?: { tr?: string; en?: string } | string;
  name?: string | { tr?: string; en?: string };
  currency?: string;
  price?: number;
  minDays?: number;
  fees?: {
    cleaningFee?: number;
    damageDeposit?: number;
  };
  dynamicPricing?: BirvillasDynamicPeriod[];
  disabledDates?: string[];
  notSelectableDates?: string[];
};

function extractJsonObjectContaining(
  text: string,
  needle: string,
  requiredSubstrings: string[]
): string | null {
  let searchFrom = 0;
  while (true) {
    const at = text.indexOf(needle, searchFrom);
    if (at < 0) return null;
    searchFrom = at + needle.length;

    let start = at;
    while (start > 0 && text[start] !== "{") start -= 1;

    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let j = start; j < Math.min(text.length, start + 500_000); j++) {
      const ch = text[j]!;
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end < 0) continue;
    const candidate = text.slice(start, end + 1);
    if (!requiredSubstrings.every((part) => candidate.includes(part))) continue;
    return candidate;
  }
}

function parseBirvillasListingFromHtml(
  html: string,
  listingId: string
): BirvillasListing | null {
  const decoded = decodeNextFlightPayloads(html);
  const raw =
    extractJsonObjectContaining(decoded, `"id":"${listingId}"`, [
      '"dynamicPricing"',
      '"fees"',
    ]) ??
    extractJsonObjectContaining(html, `"id":"${listingId}"`, [
      '"dynamicPricing"',
      '"fees"',
    ]);
  if (!raw) return null;

  const normalized = raw
    .replace(/\$undefined/g, "null")
    .replace(/,\s*([}\]])/g, "$1");
  try {
    return JSON.parse(normalized) as BirvillasListing;
  } catch {
    return null;
  }
}

function birvillasCurrency(
  value: string | null | undefined
): VillaPeriodCurrency {
  const upper = (value ?? "TRY").toUpperCase();
  if (upper === "EUR") return "EUR";
  if (upper === "USD") return "USD";
  if (upper === "GBP") return "GBP";
  return "TL";
}

function birvillasTitle(listing: BirvillasListing): string | null {
  const title = listing.title ?? listing.name;
  if (!title) return null;
  if (typeof title === "string") return title;
  return title.tr ?? title.en ?? null;
}

export function scrapeBirvillasFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeBirvillas(pageUrl)) return null;
  if (!html.includes("dynamicPricing") && !html.includes("self.__next_f")) {
    return null;
  }

  const listingId = extractBirvillasListingId(pageUrl);
  if (!listingId) {
    warnings.push("birvillas ilan id URL'den okunamadı");
    return null;
  }

  const listing = parseBirvillasListingFromHtml(html, listingId);
  if (!listing) {
    warnings.push("birvillas RSC listing verisi okunamadı");
    return null;
  }

  const currency = birvillasCurrency(listing.currency);
  const cleaningFee = positiveInt(listing.fees?.cleaningFee);
  const damageDeposit = positiveInt(listing.fees?.damageDeposit);
  const defaultMinStay = positiveInt(listing.minDays);

  const periods: MappedVillaPricePeriod[] = [];
  for (const item of listing.dynamicPricing ?? []) {
    const startKey = normalizeLooseDateKey(String(item.startDate ?? ""));
    const endKey = normalizeLooseDateKey(String(item.endDate ?? ""));
    const price = positiveInt(item.price);
    if (!startKey || !endKey || !price) continue;
    const startDate = parseDateKey(startKey);
    const endDate = parseDateKey(endKey);
    if (compareDates(startDate, endDate) > 0) continue;

    periods.push(
      buildMappedPeriod({
        sourceId: periods.length + 1,
        startDate,
        endDate,
        nightlyPrice: price,
        currency,
        minStayNights: positiveInt(item.minimumStay) ?? defaultMinStay,
        cleaningDayCount: positiveInt(item.minimumStayForCleaning),
        cleaningFee,
        cleaningFeeCurrency: currency,
        damageDeposit,
        damageDepositCurrency: currency,
      })
    );
  }

  if (periods.length === 0) {
    warnings.push("birvillas dynamicPricing dönemleri boş");
    return null;
  }

  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  for (const raw of listing.disabledDates ?? []) {
    const key = normalizeLooseDateKey(String(raw));
    if (key) occupancyByDateKey.set(key, "BOOKED");
  }

  if (occupancyByDateKey.size === 0) {
    warnings.push(
      "birvillas fiyatları alındı; disabledDates boş veya okunamadı"
    );
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "birvillas",
    pageTitle: birvillasTitle(listing) ?? extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function mapPlatoCurrency(raw: string | null | undefined): VillaPeriodCurrency {
  const value = String(raw ?? "").toUpperCase();
  if (value.includes("POUND") || value.includes("GBP") || value.includes("£")) {
    return "GBP";
  }
  if (value.includes("EURO") || value.includes("EUR") || value.includes("€")) {
    return "EUR";
  }
  if (value.includes("USD") || value.includes("DOLLAR") || value.includes("$")) {
    return "USD";
  }
  return "TL";
}

function parsePlatoMoney(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw !== "string") return null;
  const parsed = parseLocalizedMoney(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

type PlatoPriceRow = {
  price?: string | number;
  priceCurrency?: string;
  minDay?: number | string;
  cleaningPrice?: string | number;
  cleaningDay?: number | string;
  startedAt?: string;
  finishedAt?: string;
};

type PlatoDateRow = {
  status?: string;
  startedAt?: string;
  finishedAt?: string;
};

function extractPlatoVillaPayload(html: string): {
  name?: string;
  prices?: PlatoPriceRow[];
  dates?: PlatoDateRow[];
  details?: { damageDeposit?: number | string | null };
} | null {
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s
  );
  if (!match?.[1]) return null;
  try {
    const data = JSON.parse(match[1]) as {
      props?: {
        pageProps?: {
          villa?: {
            name?: string;
            prices?: PlatoPriceRow[];
            dates?: PlatoDateRow[];
            details?: { damageDeposit?: number | string | null };
            images?: unknown[];
          };
        };
      };
    };
    const villa = data.props?.pageProps?.villa;
    if (!villa || typeof villa !== "object") return null;
    if (
      !Array.isArray(villa.prices) &&
      !Array.isArray(villa.dates) &&
      !Array.isArray(villa.images)
    ) {
      return null;
    }
    return villa;
  } catch {
    return null;
  }
}

function platoDateKeyFromIso(raw: string | undefined): string | null {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return toDateKey(startOfDay(date));
}

export function scrapePlatoMacrovillaFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  const villa = extractPlatoVillaPayload(html);
  if (!villa) return null;
  const host = normalizeHost(new URL(pageUrl).hostname);
  const looksPlato =
    host.includes("villadenizi") ||
    /plato-static\.s3|macrovilla\.com/i.test(html);
  if (!looksPlato) return null;

  const depositRaw = Number(villa.details?.damageDeposit);
  const damageDeposit =
    Number.isFinite(depositRaw) && depositRaw > 0 ? Math.round(depositRaw) : null;

  const periods: MappedVillaPricePeriod[] = [];
  const seen = new Set<string>();
  let sourceId = 1;
  for (const row of villa.prices ?? []) {
    const startKey = platoDateKeyFromIso(row.startedAt);
    const endKey = platoDateKeyFromIso(row.finishedAt);
    if (!startKey || !endKey) continue;
    const startDate = parseDateKey(startKey);
    const endDate = parseDateKey(endKey);
    if (!startDate || !endDate || compareDates(startDate, endDate) > 0) continue;
    const nightlyPrice = parsePlatoMoney(row.price);
    if (nightlyPrice == null) continue;
    const currency = mapPlatoCurrency(row.priceCurrency);
    const minStayNights = Number(row.minDay);
    const cleaningFee = parsePlatoMoney(row.cleaningPrice);
    const cleaningDayCount = Number(row.cleaningDay);
    const key = `${startKey}_${endKey}_${nightlyPrice}_${currency}`;
    if (seen.has(key)) continue;
    seen.add(key);
    periods.push(
      buildMappedPeriod({
        sourceId: sourceId++,
        startDate,
        endDate,
        nightlyPrice,
        currency,
        minStayNights:
          Number.isFinite(minStayNights) && minStayNights > 0
            ? minStayNights
            : null,
        cleaningFee,
        cleaningDayCount:
          Number.isFinite(cleaningDayCount) && cleaningDayCount > 0
            ? cleaningDayCount
            : null,
        damageDeposit,
        damageDepositCurrency: currency,
      })
    );
  }
  periods.sort((a, b) => compareDates(a.startDate, b.startDate));

  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  for (const row of villa.dates ?? []) {
    const status = String(row.status ?? "").toUpperCase();
    const isBooked =
      status.includes("CLOSED") ||
      status.includes("BOOK") ||
      status.includes("RESERV") ||
      status.includes("OCCUP");
    const isOption = status.includes("OPTION") || status.includes("HOLD");
    if (!isBooked && !isOption) continue;
    const startKey = platoDateKeyFromIso(row.startedAt);
    const endKey = platoDateKeyFromIso(row.finishedAt);
    if (!startKey || !endKey) continue;
    const keys = enumerateDateKeys(startKey, endKey);
    for (const dateKey of keys) {
      if (dateKey === endKey) continue;
      occupancyByDateKey.set(dateKey, isOption ? "OPTION" : "BOOKED");
    }
  }

  if (periods.length === 0) {
    warnings.push(
      "Plato/Macrovilla: fiyat periyodu boş (sitede gizlenmiş veya tanımlanmamış olabilir)"
    );
  }
  if ((villa.dates?.length ?? 0) === 0) {
    warnings.push("Plato/Macrovilla: takvim (dates) boş");
  }

  return {
    sourceHost: host,
    strategy: "plato_macrovilla",
    pageTitle: villa.name ?? extractPageTitle(html),
    periods,
    occupancyByDateKey,
    warnings,
  };
}

function looksLikeEgetatilevleri(pageUrl: string, html: string): boolean {
  try {
    if (normalizeHost(new URL(pageUrl).hostname).includes("egetatilevleri")) {
      return true;
    }
  } catch {
    // ignore
  }
  return (
    html.includes('id="booking-seasonal-pricings"') &&
    (html.includes('id="booking-availability-ranges"') ||
      html.includes('id="booking-blocked-ranges"'))
  );
}

function mapEgetatilevleriCurrency(raw: string | null | undefined): VillaPeriodCurrency {
  const value = String(raw ?? "").toUpperCase();
  if (value === "EUR") return "EUR";
  if (value === "USD") return "USD";
  if (value === "GBP") return "GBP";
  return "TL";
}

type EgetatilevleriSeasonalPricing = {
  StartDate?: string;
  EndDate?: string;
  PricePerNight?: number | string;
  WeeklyPrice?: number | string;
  MinStayDays?: number | string;
  MinStayDaysForCleaning?: number | string;
  CleaningPrice?: number | string;
  HeatingPrice?: number | string;
};

type EgetatilevleriBlockedRange = {
  start?: string;
  end?: string;
  status?: string;
  reason?: string;
};

export function parseEgetatilevleriPeriods(
  html: string
): MappedVillaPricePeriod[] {
  const raw = extractJsonScriptById(html, "booking-seasonal-pricings");
  if (!Array.isArray(raw)) return [];

  const base = extractJsonScriptById(html, "base-currency") as {
    code?: string;
  } | null;
  const currency = mapEgetatilevleriCurrency(base?.code);
  const periods: MappedVillaPricePeriod[] = [];

  for (const item of raw as EgetatilevleriSeasonalPricing[]) {
    const startKey = normalizeLooseDateKey(String(item.StartDate ?? ""));
    const endKey = normalizeLooseDateKey(String(item.EndDate ?? ""));
    const nightlyPrice = Number(item.PricePerNight);
    if (!startKey || !endKey || !Number.isFinite(nightlyPrice) || nightlyPrice <= 0) {
      continue;
    }
    const startDate = parseDateKey(startKey);
    const endDate = parseDateKey(endKey);
    if (compareDates(startDate, endDate) > 0) continue;

    const weeklyPrice = Number(item.WeeklyPrice);
    const heatingPrice = Number(item.HeatingPrice);
    const period = buildMappedPeriod({
      sourceId: periods.length + 1,
      startDate,
      endDate,
      nightlyPrice,
      currency,
      weeklyPrice:
        Number.isFinite(weeklyPrice) && weeklyPrice > 0 ? weeklyPrice : null,
      minStayNights: Number(item.MinStayDays),
      cleaningDayCount: Number(item.MinStayDaysForCleaning),
      cleaningFee: Number(item.CleaningPrice),
      cleaningFeeCurrency: currency,
    });
    if (Number.isFinite(heatingPrice) && heatingPrice > 0) {
      period.poolHeatingIndoorFee = Math.round(heatingPrice);
      period.poolHeatingIndoorFeeCurrency = currency;
    }
    periods.push(period);
  }

  return periods.sort((a, b) => compareDates(a.startDate, b.startDate));
}

export function parseEgetatilevleriOccupancy(html: string): {
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  checkInDateKeys: Set<string>;
} {
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  const raw =
    extractJsonScriptById(html, "booking-availability-ranges") ??
    extractJsonScriptById(html, "booking-blocked-ranges");
  if (!Array.isArray(raw)) {
    return { occupancyByDateKey, checkInDateKeys };
  }

  for (const item of raw as EgetatilevleriBlockedRange[]) {
    const status = String(item.status ?? item.reason ?? "").toLowerCase();
    const booked =
      /blocked|completed|booked|rezerve|dolu/.test(status) ||
      /rezerve|dolu/i.test(String(item.reason ?? ""));
    if (!booked) continue;

    const startKey = normalizeLooseDateKey(String(item.start ?? ""));
    const endKey = normalizeLooseDateKey(String(item.end ?? ""));
    if (!startKey || !endKey) continue;

    let cursor = parseDateKey(startKey);
    const end = parseDateKey(endKey);
    if (compareDates(cursor, end) >= 0) continue;

    checkInDateKeys.add(startKey);
    while (compareDates(cursor, end) < 0) {
      occupancyByDateKey.set(toDateKey(cursor), "BOOKED");
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return { occupancyByDateKey, checkInDateKeys };
}

function scrapeEgetatilevleriFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  if (!looksLikeEgetatilevleri(pageUrl, html)) return null;

  const periods = parseEgetatilevleriPeriods(html);
  const { occupancyByDateKey, checkInDateKeys } =
    parseEgetatilevleriOccupancy(html);

  if (periods.length === 0 && occupancyByDateKey.size === 0) {
    warnings.push("egetatilevleri: sezon fiyatı ve takvim okunamadı");
    return null;
  }
  if (periods.length === 0) {
    warnings.push("egetatilevleri: sezon fiyatı bulunamadı");
  }
  if (occupancyByDateKey.size === 0) {
    warnings.push("egetatilevleri: dolu gün bulunamadı");
  }

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "egetatilevleri",
    pageTitle: extractPageTitle(html),
    periods,
    occupancyByDateKey,
    checkInDateKeys,
    warnings,
  };
}

function scrapeTurizmplusFromHtml(
  pageUrl: string,
  html: string,
  warnings: string[]
): ScrapedVillaPage | null {
  const villa = parseTurizmplusVilla(html);
  if (!villa || villa.periods.length === 0) return null;

  const periods = villa.periods.map((period, index) =>
    buildMappedPeriod({
      sourceId: index + 1,
      startDate: parseDateKey(period.startDate),
      endDate: parseDateKey(period.endDate),
      nightlyPrice: period.nightlyRate,
      currency: villa.currency,
      minStayNights: period.minStay,
      prepaymentRate: villa.prepaymentRate,
      cleaningFee: period.cleaningFee,
      cleaningDayCount: period.cleaningDayCount,
      damageDeposit: villa.damageDeposit,
    })
  );
  warnings.push(
    "MyVillaCity fiyat dönemleri sayfadan okundu. Dolu gün listesi bu sitede sayfaya gömülü değil."
  );

  return {
    sourceHost: normalizeHost(new URL(pageUrl).hostname),
    strategy: "turizmplus",
    pageTitle: villa.name,
    periods,
    occupancyByDateKey: new Map(),
    warnings,
  };
}

export async function scrapeExternalVillaPage(
  pageUrl: string
): Promise<ScrapedVillaPage> {
  let parsed: URL;
  try {
    parsed = new URL(pageUrl.trim());
  } catch {
    throw new Error("Geçersiz villa sayfası URL'si");
  }
  if (!/^https?:$/i.test(parsed.protocol)) {
    throw new Error("URL http veya https olmalı");
  }

  const warnings: string[] = [];
  const normalizedUrl = parsed.toString();
  const entityIdEarly =
    looksLikeVillaApiSite(normalizedUrl) &&
    extractEntityIdFromPageUrl(normalizedUrl);

  let html = "";
  let preferPlaywrightFallback = false;
  if (hasExternalScrapeProxy()) {
    warnings.push("EXTERNAL_SCRAPE_PROXY aktif; scrape istekleri proxy üzerinden");
  }
  if (entityIdEarly) {
    // Cloudflare sayfa 429 sık; entityId varsa doğrudan API ailesine git
    warnings.push(
      `entityId=${entityIdEarly} verildi; villa API ailesi için sayfa HTML atlandı`
    );
  } else {
    try {
      html = await fetchText(normalizedUrl);
      await sleep(EXTERNAL_PAGE_SCRAPE_DELAY_MS);
      if (
        hostPrefersBrowserFallback(normalizedUrl) &&
        looksLikeCloudflareChallenge(html)
      ) {
        preferPlaywrightFallback = true;
        warnings.push(
          "Sayfa HTML Cloudflare challenge; Playwright yedek yoluna geçilecek"
        );
      }
    } catch (error) {
      if (
        hostPrefersBrowserFallback(normalizedUrl) &&
        isBlockedHttpError(error)
      ) {
        preferPlaywrightFallback = true;
        warnings.push(
          error instanceof Error
            ? `Sayfa HTML alınamadı (${error.message}); Playwright yedek yol`
            : "Sayfa HTML alınamadı; Playwright yedek yol"
        );
      } else {
        const entityIdFallback =
          looksLikeVillaApiSite(normalizedUrl) &&
          extractEntityIdFromPageUrl(normalizedUrl);
        if (!entityIdFallback) throw error;
        warnings.push(
          error instanceof Error
            ? `Sayfa HTML alınamadı (${error.message}); API entityId fallback`
            : "Sayfa HTML alınamadı; API entityId fallback"
        );
      }
    }
  }

  if (preferPlaywrightFallback && looksLikeVillaApiSite(normalizedUrl)) {
    try {
      const viaBrowser = await scrapeVillaApiViaPlaywright(
        normalizedUrl,
        warnings
      );
      if (viaBrowser) return finalizeScrapedPage(viaBrowser, html);
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Playwright yedek yol başarısız: ${error.message}`
          : "Playwright yedek yol başarısız"
      );
    }
  }

  if (preferPlaywrightFallback && looksLikeHepsivillaHost(normalizedUrl)) {
    try {
      const viaBrowser = await scrapeHepsivillaViaPlaywright(
        normalizedUrl,
        warnings
      );
      if (viaBrowser) return finalizeScrapedPage(viaBrowser, html);
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Hepsivilla Playwright yedek başarısız: ${error.message}`
          : "Hepsivilla Playwright yedek başarısız"
      );
    }
  }

  if (html) {
    const turizmplus = scrapeTurizmplusFromHtml(normalizedUrl, html, warnings);
    if (turizmplus) return finalizeScrapedPage(turizmplus, html);
  }

  const birvillas = scrapeBirvillasFromHtml(normalizedUrl, html, warnings);
  if (birvillas) return finalizeScrapedPage(birvillas, html);

  const plato = scrapePlatoMacrovillaFromHtml(normalizedUrl, html, warnings);
  if (plato) return finalizeScrapedPage(plato, html);

  const egetatilevleri = scrapeEgetatilevleriFromHtml(
    normalizedUrl,
    html,
    warnings
  );
  if (egetatilevleri) return finalizeScrapedPage(egetatilevleri, html);

  const rezervasyonyap = scrapeRezervasyonyapFromHtml(
    normalizedUrl,
    html,
    warnings
  );
  if (rezervasyonyap) return finalizeScrapedPage(rezervasyonyap, html);

  const heryer = scrapeHeryervillamFromHtml(parsed.toString(), html, warnings);
  if (heryer) return finalizeScrapedPage(heryer, html);

  const tatilvillamda = scrapeTatilvillamdaFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (tatilvillamda) return finalizeScrapedPage(tatilvillamda, html);

  const luxuryvillam = scrapeLuxuryvillamFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (luxuryvillam) return finalizeScrapedPage(luxuryvillam, html);

  const yazlikvillaci = await scrapeYazlikvillaciFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (yazlikvillaci) return finalizeScrapedPage(yazlikvillaci, html);

  const villavillam = await scrapeVillavillamFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (
    looksLikeVillaApiSite(normalizedUrl) &&
    !preferPlaywrightFallback &&
    villaApiScrapeLooksBlocked(villavillam, warnings)
  ) {
    try {
      const viaBrowser = await scrapeVillaApiViaPlaywright(
        normalizedUrl,
        warnings
      );
      if (viaBrowser) return finalizeScrapedPage(viaBrowser, html);
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Playwright yedek yol başarısız: ${error.message}`
          : "Playwright yedek yol başarısız"
      );
    }
  }
  if (villavillam) return finalizeScrapedPage(villavillam, html);

  const tatilvillasi = await scrapeTatilvillasiFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (tatilvillasi) return finalizeScrapedPage(tatilvillasi, html);

  const akdenizdevilla = scrapeAkdenizdevillaFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (akdenizdevilla) return finalizeScrapedPage(akdenizdevilla, html);

  const akdenizvillam = scrapeAkdenizvillamFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (akdenizvillam) return finalizeScrapedPage(akdenizvillam, html);

  const villavakti = await scrapeVillavaktiFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (villavakti) return finalizeScrapedPage(villavakti, html);

  const labirent = scrapeLabirentFethiyeFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (labirent) return finalizeScrapedPage(labirent, html);

  const productDetailRsc = scrapeProductDetailRscFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (productDetailRsc) return finalizeScrapedPage(productDetailRsc, html);

  const elitvillam = await scrapeElitvillamFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (elitvillam) return finalizeScrapedPage(elitvillam, html);

  const hepsivilla = await scrapeHepsivillaFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (
    looksLikeHepsivillaHost(normalizedUrl) &&
    !preferPlaywrightFallback &&
    (!hepsivilla ||
      (hepsivilla.periods.length === 0 &&
        hepsivilla.occupancyByDateKey.size === 0)) &&
    (looksLikeCloudflareChallenge(html) ||
      warnings.some((w) => isBlockedHttpError(new Error(w))))
  ) {
    try {
      const viaBrowser = await scrapeHepsivillaViaPlaywright(
        normalizedUrl,
        warnings
      );
      if (viaBrowser) return finalizeScrapedPage(viaBrowser, html);
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? `Hepsivilla Playwright yedek başarısız: ${error.message}`
          : "Hepsivilla Playwright yedek başarısız"
      );
    }
  }
  if (hepsivilla) return finalizeScrapedPage(hepsivilla, html);

  const villakalkan = scrapeVillakalkanFromHtml(
    parsed.toString(),
    html,
    warnings
  );
  if (villakalkan) return finalizeScrapedPage(villakalkan, html);

  const kaskavilla = await scrapeKaskavillaFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (kaskavilla) return finalizeScrapedPage(kaskavilla, html);

  const kvt = await scrapeKvtFromPage(parsed.toString(), html, warnings);
  if (kvt) return finalizeScrapedPage(kvt, html);

  const villajoye = await scrapeVillajoyeFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (villajoye) return finalizeScrapedPage(villajoye, html);

  const villasayfam = await scrapeVillasayfamFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (villasayfam) return finalizeScrapedPage(villasayfam, html);

  const tatilkentim = await scrapeTatilkentimFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (tatilkentim) return finalizeScrapedPage(tatilkentim, html);

  const villaoteltatili = await scrapeVillaoteltatiliFromPage(
    parsed.toString(),
    html,
    warnings
  );
  if (villaoteltatili) return finalizeScrapedPage(villaoteltatili, html);

  const bocek = await scrapeBoceksoft(parsed.toString(), html, warnings);
  if (bocek) return finalizeScrapedPage(bocek, html);

  const next = parseNextDataPeriodsAndOccupancy(html);
  if (next && next.periods.length > 0) {
    return finalizeScrapedPage(
      {
      sourceHost: normalizeHost(parsed.hostname),
      strategy: "next_data",
      pageTitle: extractPageTitle(html),
      periods: next.periods,
      occupancyByDateKey: next.occupancyByDateKey,
      warnings,
      },
      html
    );
  }

  const generic = parseGenericHtmlPeriods(html);
  if (generic.length > 0) {
    if (!next || next.occupancyByDateKey.size === 0) {
      warnings.push(
        "Müsaitlik takvimi bu sitede otomatik okunamadı; yalnızca fiyat periyotları aktarıldı"
      );
    }
    return finalizeScrapedPage(
      {
      sourceHost: normalizeHost(parsed.hostname),
      strategy: "html_periods",
      pageTitle: extractPageTitle(html),
      periods: generic,
      occupancyByDateKey: next?.occupancyByDateKey ?? new Map(),
      warnings,
      },
      html
    );
  }

  throw new Error(
    "Bu villa sayfasından fiyat/takvim okunamadı. Desteklenen örnekler: heryervillam.com, hepsivilla.com, kastavillam.com, elitvillam.com, tatilvillamda.com, luxuryvillam.com, kaskavilla.com, villaevreni.com, tatilvillasi.com.tr, villavillam.com.tr, villacim.com.tr, tatilpremium.com, ovillam.com, akdenizvillam.com, akdenizdevilla.com, villavakti.com, villaciniz.com.tr, villapaketi.com, villayolu.com, villaekstra.com, mustakilvillam.com, myvillacity.com, villakilavuzu.com, villakalkan.com.tr, yazlikvillaci.com.tr, yazvillalari.com, yazlikcim.com.tr, risusvillatatili.com, tatilkentim.com, villasayfam.com, villaoteltatili.com, villajoye.com, rezervasyonyap.tr, villareyonu.com, myworldvilla.com, birvillas.com, villadenizi.com.tr (Plato/Macrovilla), egetatilevleri.com.tr, kiralikvilladatatil.com / dalvillalari.com (Boceksoft), __NEXT_DATA__ periyot içeren Next.js siteleri, veya HTML dönem fiyat tablosu."
  );
}
