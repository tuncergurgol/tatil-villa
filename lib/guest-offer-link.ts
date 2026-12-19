import { createHmac, timingSafeEqual } from "node:crypto";
import type { LoyaltyTier } from "@prisma/client";
import { getAuthSecret } from "@/lib/auth-secret";
import { LOYALTY_TIER_META, LOYALTY_TIER_ORDER } from "@/lib/loyalty-config";

/** Villa linkindeki sadakat indirimi. Query: ?teklif= */
export const GUEST_OFFER_PARAM = "teklif";

const OFFER_TTL_SECONDS = 90 * 24 * 60 * 60;

type OfferPayload = {
  t: string;
  r: number;
  exp: number;
};

function offerSecret() {
  return getAuthSecret() ?? "";
}

function toBase64Url(value: string | Buffer) {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLength), "base64");
}

function signPayload(encodedPayload: string, secret: string) {
  return toBase64Url(createHmac("sha256", secret).update(encodedPayload).digest());
}

export function loyaltyDiscountLabel(rate: number) {
  const tier = LOYALTY_TIER_ORDER.find(
    (key: LoyaltyTier) => LOYALTY_TIER_META[key].voucherPercent === rate
  );
  if (!tier) return `Sadakat indirimi (%${rate})`;
  return `${LOYALTY_TIER_META[tier].label} indirimi (%${rate})`;
}

export function loyaltyDiscountAmount(accommodationTotal: number, rate: number) {
  if (accommodationTotal <= 0 || rate <= 0) return 0;
  return Math.round((accommodationTotal * rate) / 100);
}

/**
 * Üye sınıfı ve teklif linki aynı sadakat indirimidir.
 * Oranlar toplanmaz; en yüksek oran konaklama bedeline bir kez uygulanır.
 */
export function collapseLoyaltyDiscount(input: {
  accommodationTotal: number;
  rates: number[];
}) {
  const rate = input.rates.reduce(
    (max, value) => Math.max(max, Number.isFinite(value) ? value : 0),
    0
  );
  return {
    rate,
    amount: loyaltyDiscountAmount(input.accommodationTotal, rate),
  };
}

/** Telefon + sadakat oranı imzalı link. Secret yoksa boş döner. */
export function createGuestOfferToken(input: { phone: string; rate: number }) {
  const secret = offerSecret();
  const tail = input.phone.replace(/\D/g, "").slice(-10);
  const rate = Math.round(input.rate);
  if (!secret || tail.length < 10 || rate <= 0 || rate > 100) return "";

  const payload: OfferPayload = {
    t: tail,
    r: rate,
    exp: Math.floor(Date.now() / 1000) + OFFER_TTL_SECONDS,
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  return `${encodedPayload}.${signPayload(encodedPayload, secret)}`;
}

export function verifyGuestOfferToken(
  token: string | null | undefined
): { rate: number; label: string; phoneTail: string } | null {
  const secret = offerSecret();
  if (!secret || !token?.trim()) return null;

  try {
    const [encodedPayload, signature] = token.trim().split(".");
    if (!encodedPayload || !signature) return null;
    const expected = signPayload(encodedPayload, secret);
    const left = Buffer.from(signature);
    const right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

    const payload = JSON.parse(fromBase64Url(encodedPayload).toString("utf8")) as OfferPayload;
    if (!payload?.t || typeof payload.r !== "number" || typeof payload.exp !== "number") {
      return null;
    }
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (payload.r <= 0 || payload.r > 100) return null;
    const phoneTail = String(payload.t).replace(/\D/g, "").slice(-10);
    if (phoneTail.length < 10) return null;
    return {
      rate: payload.r,
      label: loyaltyDiscountLabel(payload.r),
      phoneTail,
    };
  } catch {
    return null;
  }
}

export function appendGuestOfferParam(url: string, token: string) {
  const trimmed = token.trim();
  if (!trimmed) return url;
  const joiner = url.includes("?") ? "&" : "?";
  return `${url}${joiner}${GUEST_OFFER_PARAM}=${encodeURIComponent(trimmed)}`;
}
