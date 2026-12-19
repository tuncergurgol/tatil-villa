import { Prisma } from "@prisma/client";
import {
  AGENCY_MESSAGE_TEMPLATE_ROW_1_6,
  AGENCY_MESSAGE_TEMPLATE_ROW_1_7,
  AGENCY_MESSAGE_TEMPLATE_ROW_10_2,
  AGENCY_MESSAGE_TEMPLATE_ROW_10_3,
} from "@/lib/agency-message-row-no";
import {
  normalizeActivityLogs,
  parseActivityLogDate,
} from "@/lib/booking-activity-log-core";
import { prisma } from "@/lib/db";
import { normalizeTurkishPhoneDigits } from "@/lib/phone-utils";

/** Misafire giden bilgilendirme şablonları. Yeni villa talebi değilse YumYum karışmaz. */
const GUEST_NOTICE_TEMPLATE_ROWS = [102, 103, 104, 105, 106, 111, 113, 114];
/** Ön ödeme bilgisi (10.2 / 10.3 ve eski 1.6 / 1.7). */
const PAYMENT_INFO_TEMPLATE_ROWS = [
  AGENCY_MESSAGE_TEMPLATE_ROW_10_2,
  AGENCY_MESSAGE_TEMPLATE_ROW_10_3,
  AGENCY_MESSAGE_TEMPLATE_ROW_1_6,
  AGENCY_MESSAGE_TEMPLATE_ROW_1_7,
];
const NOTICE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export function looksLikeNewVillaRequest(text: string) {
  const value = text.toLocaleLowerCase("tr-TR");
  if (
    /\b(villa|rezervasyon|rezerv|müsait|musait|uygun|fiyat|konakla|bungalov|balayı|balayi|jakuzi|havuzlu)\b/.test(
      value
    )
  ) {
    return true;
  }
  if (/\d{1,2}\s*[./-]\s*\d{1,2}/.test(value)) return true;
  if (
    /(ocak|şubat|subat|mart|nisan|mayıs|mayis|haziran|temmuz|ağustos|agustos|eylül|eylul|ekim|kasım|kasim|aralık|aralik)/.test(
      value
    )
  ) {
    return true;
  }
  if (
    /\b(kaş|kas|kalkan|fethiye|ölüdeniz|oludeniz|bodrum|çeşme|cesme|marmaris|göcek|gocek|faralya|ovacık|ovacik|datça|datca)\b/.test(
      value
    )
  ) {
    return true;
  }
  if (/\b\d+\s*(kişi|kisi|gece|yetişkin|yetiskin)\b/.test(value)) return true;
  return false;
}

export async function hasRecentGuestNotice(phone: string) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (digits.length < 10) return false;
  const since = new Date(Date.now() - NOTICE_WINDOW_MS);
  const logs = await prisma.bookingScheduledMessageLog.findMany({
    where: {
      templateRowNo: { in: GUEST_NOTICE_TEMPLATE_ROWS },
      sentAt: { gte: since },
    },
    orderBy: { sentAt: "desc" },
    take: 400,
    select: { booking: { select: { guestPhone: true } } },
  });
  return logs.some(
    (log) => normalizeTurkishPhoneDigits(log.booking.guestPhone) === digits
  );
}

function foldGuestText(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Ödeme bilgisi giden misafirde tarih/kişi sayısı yeni talep sayılmaz.
 * Yalnızca açık bir yeni seçenek isteği asistanı açar.
 */
export function looksLikeExplicitNewOptionRequest(text: string) {
  const value = foldGuestText(text);
  if (!value) return false;
  const phrases = [
    "yeni secenek",
    "baska secenek",
    "baska bir secenek",
    "farkli secenek",
    "farkli bir secenek",
    "alternatif secenek",
    "alternatif villa",
    "baska villa",
    "baska bir villa",
    "farkli villa",
    "yeni villa",
    "baska yer",
    "farkli yer",
    "baska konaklama",
    "farkli konaklama",
    "yeni talep",
    "secenek talep",
    "villa ariyorum",
    "villa lazim",
    "villa istiyorum",
    "villa isterim",
    "villa bakar",
    "villa var mi",
    "secenek gonder",
    "secenek istiyorum",
    "secenek isterim",
    "secenek bakar",
    "secenek lazim",
  ];
  return phrases.some((phrase) => value.includes(phrase));
}

function detailsHaveRecentPrepaymentShare(details: unknown, sinceMs: number) {
  const parsed =
    typeof details === "string"
      ? (() => {
          try {
            return JSON.parse(details) as unknown;
          } catch {
            return null;
          }
        })()
      : details;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return false;
  }
  return normalizeActivityLogs(
    (parsed as { activityLogs?: unknown }).activityLogs
  ).some((log) => {
    if (log.action !== "prepayment_shared") return false;
    const at = parseActivityLogDate(log.at);
    return Boolean(at && at.getTime() >= sinceMs);
  });
}

/** Son 14 günde bu telefona ön ödeme bilgisi gittiyse true. */
export async function hasRecentPaymentInfo(phone: string) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (digits.length < 10) return false;
  const since = new Date(Date.now() - NOTICE_WINDOW_MS);
  const [logged, bookings] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string }>>`
      SELECT l.id
      FROM "BookingScheduledMessageLog" l
      INNER JOIN "Booking" b ON b.id = l."bookingId"
      WHERE l."templateRowNo" IN (${Prisma.join(PAYMENT_INFO_TEMPLATE_ROWS)})
        AND l."sentAt" >= ${since}
        AND right(regexp_replace(b."guestPhone", '\\D', '', 'g'), 10) = ${digits}
      LIMIT 1
    `,
    prisma.$queryRaw<Array<{ details: unknown }>>`
      SELECT details
      FROM "Booking"
      WHERE "updatedAt" >= ${since}
        AND right(regexp_replace("guestPhone", '\\D', '', 'g'), 10) = ${digits}
      ORDER BY "updatedAt" DESC
      LIMIT 8
    `,
  ]);
  if (logged.length > 0) return true;
  return bookings.some((booking) =>
    detailsHaveRecentPrepaymentShare(booking.details, since.getTime())
  );
}

export async function shouldAssistantReplyToWhatsappGuest(
  phone: string,
  text: string
) {
  if (await hasRecentPaymentInfo(phone)) {
    return looksLikeExplicitNewOptionRequest(text);
  }
  if (looksLikeNewVillaRequest(text)) return true;
  if (await hasRecentGuestNotice(phone)) return false;
  return true;
}
