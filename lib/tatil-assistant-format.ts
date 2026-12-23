import { sanitizePublicBookingDomain } from "@/lib/booking-site-brand";
import {
  appendGuestOfferParam,
  loyaltyDiscountAmount,
} from "@/lib/guest-offer-link";
import type { AvailabilitySearchResultItem } from "@/lib/queries/availability-search";
import {
  STAY_OPTIONAL_FEE_OPTIONS,
  STAY_PERIOD_POOL_OPTIONAL_FEE_KEYS,
  positiveFee,
  resolveExtraBedFeeAmount,
  resolveOptionalFeeAmount,
  resolveOverCapacityGuests,
  resolvePoolHeatingStayAmount,
  shouldUsePeriodPoolOptionalFees,
  type HeatedPoolOption,
  type StayOptionalFeeKey,
  type StayPeriodFees,
} from "@/lib/stay-period-fees";
import {
  appendUndocumentedBookingAccessParam,
  createUndocumentedVillaBookingAccessToken,
} from "@/lib/undocumented-villa-booking-access";
import { villaPublicPath } from "@/lib/villa-public-path";

function withGuestBookingAccess(
  url: string,
  item: Pick<AvailabilitySearchResultItem, "id" | "documented">
) {
  if (item.documented !== false) return url;
  return appendUndocumentedBookingAccessParam(
    url,
    createUndocumentedVillaBookingAccessToken(item.id)
  );
}

export function buildAssistantVillaPublicUrl(
  domain: string | null | undefined,
  slug: string,
  checkIn?: string,
  checkOut?: string,
  adults?: number
) {
  const host = sanitizePublicBookingDomain(domain);
  const params = new URLSearchParams();
  if (checkIn) params.set("checkIn", checkIn);
  if (checkOut) params.set("checkOut", checkOut);
  if (adults) params.set("adults", String(adults));
  const query = params.toString();
  return `https://${host}${villaPublicPath(slug)}${query ? `?${query}` : ""}`;
}

export function formatAssistantVillaSummary(
  item: AvailabilitySearchResultItem,
  domain?: string | null,
  options?: {
    adults?: number;
    offerToken?: string;
    discountRate?: number;
    discountLabel?: string;
  }
) {
  const discountAmount = loyaltyDiscountAmount(
    item.quote.accommodationTotal,
    options?.discountRate ?? 0
  );
  const payable = Math.max(0, item.quote.total - discountAmount);
  const price =
    item.quote.valid && payable > 0
      ? `${payable.toLocaleString("tr-TR")} ${item.quote.currency}`
      : "Fiyat için iletişime geçin";
  const adults =
    options?.adults && options.adults > 0
      ? options.adults
      : item.guests + item.extraCapacity > 0
        ? item.guests
        : undefined;
  const link = appendGuestOfferParam(
    withGuestBookingAccess(
      buildAssistantVillaPublicUrl(
        domain,
        item.slug,
        item.checkIn,
        item.checkOut,
        adults
      ),
      item
    ),
    options?.offerToken ?? ""
  );

  return {
    id: item.id,
    name: item.name,
    region: item.regionName,
    guests: adults ?? item.guests,
    extraCapacity: item.extraCapacity,
    nights: item.quote.nights,
    totalPrice: price,
    discountLabel:
      (options?.discountRate ?? 0) > 0 ? options?.discountLabel || "Üye indirimi" : "",
    checkIn: item.checkIn,
    checkOut: item.checkOut,
    link,
    image: item.image,
  };
}

export const ASSISTANT_FIRST_OPTION_COUNT = 5;
export const ASSISTANT_MORE_OPTION_COUNT = 4;
export const ASSISTANT_MAX_MORE_ROUNDS = 3;
export const ASSISTANT_REFRESH_CRITERIA_MESSAGE =
  "Dilerseniz kriterleri birlikte yenileyelim.";

export const ASSISTANT_EMPTY_SEARCH_MESSAGE =
  "Bu kriterlerle uygun villa bulamadım. Tarih, bölge, kişi sayısı veya özelliği değiştirebilirsek yeniden bakabilirim.";

export function assistantOutsideServiceMessage(place: string) {
  return `${turkishLocative(place)} size hizmet veremiyoruz.`;
}

export function assistantMissingPriceMessage(place: string) {
  return `${turkishLocative(place)} henüz fiyat bilgisi iletilmedi, Tesis sahibi ile iletişime geçip size bilgi vereceğim.`;
}

/** Villa adı verilmiş ama tarihte fiyat yoksa alternatif sorusu. */
export function assistantMissingVillaPriceOfferMessage(villaName: string) {
  const name = villaName.trim() || "Bu villa";
  return `${name}'da fiyatlar henüz belirlenmedi. Farklı seçenekler sunmamı ister misiniz?`;
}

export const ASSISTANT_VILLA_PRICE_WATCH_CONFIRM =
  "Fiyat Bilgisi geldiğinde size bilgi vereceğim efendim.";

export const ASSISTANT_UPDATE_HINT_MESSAGE =
  "Tarih, kişi sayısı, bölge ya da bir özellik yazarsanız seçeneklere birlikte bakalım.";

export const ASSISTANT_FAREWELL_REPLY =
  "Teşekkür ederiz. Tatil planınız netleştiğinde yazmanız yeterli; size yardımcı olmaktan memnuniyet duyarız. İyi günler dileriz.";

export function turkishLocative(name: string) {
  const lower = name.toLocaleLowerCase("tr-TR");
  const vowels = "aıoueiöü";
  const lastVowel = [...lower].reverse().find((char) => vowels.includes(char)) ?? "a";
  const back = "aıou".includes(lastVowel);
  const hard = "çfhkpşst".includes(lower.slice(-1));
  const suffix = `${hard ? "t" : "d"}${back ? "a" : "e"}`;
  return `${name}’${suffix}`;
}

function featurePhrase(name: string) {
  let text = name.replace(/\s*villalar$/iu, "").trim().toLocaleLowerCase("tr-TR");
  text = text.replace(/manzaras[ıi]$/iu, "manzaralı");
  if (/havuz$/iu.test(text)) text = `${text}lu`;
  return text;
}

function joinTurkish(items: string[]) {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} ve ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} ve ${items[items.length - 1]}`;
}

/** Arama başlamadan önce müşteriye kriterleri nazikçe söyler. */
export function buildAssistantLookingMessage(input: {
  regionNames?: string[];
  regionAny?: boolean;
  amenityNames?: string[];
}) {
  const features = joinTurkish(
    (input.amenityNames ?? []).map(featurePhrase).filter(Boolean)
  );
  const names = (input.regionNames ?? []).filter(Boolean);
  const place = input.regionAny || names.length === 0
    ? "Tüm bölgelerde"
    : names.length === 1
      ? turkishLocative(names[0]!)
      : `${joinTurkish(names)} için`;
  const subject = features ? `${place} ${features} seçenekleri` : `${place} seçenekleri`;
  const sentence = `${subject} inceliyorum, uygun olanları size sunacağım.`;
  return sentence.charAt(0).toLocaleUpperCase("tr-TR") + sentence.slice(1);
}

export function isAssistantMoreOptionsRequest(text: string) {
  const normalized = text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return (
    normalized.includes("baska yok") ||
    normalized.includes("baska var") ||
    normalized.includes("baska secenek") ||
    normalized === "baska"
  );
}

export function pricedAssistantVillas(
  items: AvailabilitySearchResultItem[]
) {
  return items
    .filter((item) => item.quote.valid && item.quote.total > 0)
    .sort(
      (left, right) =>
        left.quote.total - right.quote.total ||
        left.name.localeCompare(right.name, "tr")
    );
}

export function formatAssistantVillasForChat(
  items: AvailabilitySearchResultItem[],
  domain?: string | null
) {
  return items
    .slice(0, ASSISTANT_FIRST_OPTION_COUNT)
    .map((item) => formatAssistantVillaSummary(item, domain));
}

function moneyTl(amount: number) {
  return `${Math.round(amount).toLocaleString("tr-TR")} TL`;
}

export type AssistantOfferPriceDetail = {
  fees?: StayPeriodFees | null;
  heatedPools?: HeatedPoolOption[];
  baseCapacity?: number;
  children?: number;
  pets?: number;
};

function stayPriceLines(input: {
  nights: number;
  accommodationTotal: number;
  cleaningFee: number;
  checkIn: string;
  checkOut: string;
  adults: number;
  discountAmount: number;
  discountLabel: string;
  detail?: AssistantOfferPriceDetail | null;
}) {
  const fees = input.detail?.fees;
  const heatedPools = input.detail?.heatedPools ?? [];
  const adults = input.adults;
  const children = input.detail?.children ?? 0;
  const pets = input.detail?.pets ?? 0;
  const baseCapacity = input.detail?.baseCapacity ?? 0;
  const usePeriodPoolFees = shouldUsePeriodPoolOptionalFees(heatedPools);
  const lines = [
    "Fiyat detayları aşağıdaki gibidir:",
    `KONAKLAMA BEDELİ (${input.nights} GECE): ${moneyTl(input.accommodationTotal)}`,
  ];
  let extras = 0;

  if (input.cleaningFee > 0) {
    lines.push(`TEMİZLİK ÜCRETİ: ${moneyTl(input.cleaningFee)}`);
  }

  const petCleaning = pets > 0 ? positiveFee(fees?.petCleaningFee) : 0;
  if (petCleaning > 0) {
    extras += petCleaning;
    lines.push(`EVCİL HAYVAN TEMİZLİK BEDELİ: ${moneyTl(petCleaning)}`);
  }

  const extraBedTotal = resolveExtraBedFeeAmount({
    overCapacityGuests: resolveOverCapacityGuests(adults, children, baseCapacity),
    nights: input.nights,
    unitFee: positiveFee(fees?.extraBedFee),
  });
  if (extraBedTotal > 0) {
    extras += extraBedTotal;
    lines.push(`EK YATAK BEDELİ: ${moneyTl(extraBedTotal)}`);
  }

  if (fees) {
    for (const option of STAY_OPTIONAL_FEE_OPTIONS) {
      if (
        !usePeriodPoolFees &&
        STAY_PERIOD_POOL_OPTIONAL_FEE_KEYS.has(option.key)
      ) {
        continue;
      }
      const amount = resolveOptionalFeeAmount(
        option.key as StayOptionalFeeKey,
        positiveFee(fees[option.key]),
        input.nights
      );
      if (amount <= 0) continue;
      extras += amount;
      lines.push(
        `${option.label.toLocaleUpperCase("tr-TR")}: ${moneyTl(amount)}`
      );
    }
  }

  if (!usePeriodPoolFees && input.checkIn && input.checkOut) {
    for (const pool of heatedPools) {
      const pricing = resolvePoolHeatingStayAmount({
        periods: pool.periods,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
      });
      if (pricing.total <= 0) continue;
      extras += pricing.total;
      const poolName = pool.name.toLocaleUpperCase("tr-TR");
      lines.push(`HAVUZ ISITMA (${poolName}): ${moneyTl(pricing.total)}`);
    }
  }

  if (input.discountAmount > 0) {
    const label = (input.discountLabel || "Sadakat indirimi").toLocaleUpperCase(
      "tr-TR"
    );
    lines.push(`${label}: ${moneyTl(input.discountAmount)}`);
  }

  const payable = Math.max(
    0,
    input.accommodationTotal + input.cleaningFee + extras - input.discountAmount
  );
  lines.push(`TOPLAM: ${moneyTl(payable)}`);
  return lines;
}

export function formatAssistantVillaOfferMessage(
  item: AvailabilitySearchResultItem,
  options?: {
    domain?: string | null;
    guestName?: string | null;
    adults?: number;
    brand?: string;
    discount?: { rate: number; label: string; token?: string } | null;
    priceDetail?: AssistantOfferPriceDetail | null;
  }
) {
  const greeting = options?.guestName?.trim()
    ? `Merhaba ${options.guestName.trim()},`
    : "Merhaba,";
  const discountRate = options?.discount?.rate ?? 0;
  const discountAmount = loyaltyDiscountAmount(
    item.quote.accommodationTotal,
    discountRate
  );
  const url = appendGuestOfferParam(
    withGuestBookingAccess(
      buildAssistantVillaPublicUrl(
        options?.domain,
        item.slug,
        item.checkIn,
        item.checkOut,
        options?.adults
      ),
      item
    ),
    options?.discount?.token ?? ""
  );
  const detailLines = stayPriceLines({
    nights: item.quote.nights,
    accommodationTotal: item.quote.accommodationTotal,
    cleaningFee: item.quote.cleaningFee,
    checkIn: item.checkIn,
    checkOut: item.checkOut,
    adults: options?.adults ?? 0,
    discountAmount,
    discountLabel: options?.discount?.label || "Sadakat indirimi",
    detail: options?.priceDetail,
  });

  return [
    greeting,
    "",
    `${item.name} uygun görünüyor:`,
    `Giriş: ${item.checkIn}`,
    `Çıkış: ${item.checkOut}`,
    `Gece: ${item.quote.nights}`,
    ...(options?.adults ? [`Kişi: ${options.adults}`] : []),
    "",
    ...detailLines,
    "",
    url,
    "",
    options?.brand?.trim() || "Tatildeyiz",
  ].join("\n");
}

export function formatAssistantVillaOfferMessages(
  items: AvailabilitySearchResultItem[],
  options?: {
    domain?: string | null;
    guestName?: string | null;
    adults?: number;
    brand?: string;
  }
) {
  return items.map((item) => formatAssistantVillaOfferMessage(item, options));
}
