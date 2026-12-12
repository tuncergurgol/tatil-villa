import { prisma } from "@/lib/db";
import { normalizeGuestEmail } from "@/lib/booking-guest-contact";
import {
  resolveCustomerLoyaltyTier,
  resolveCustomerStayCount,
} from "@/lib/customer-loyalty";
import { LOYALTY_TIER_META } from "@/lib/loyalty-config";
import { higherLoyaltyTier } from "@/lib/returning-guest-shared";
import {
  normalizeStoredTurkishPhone,
  normalizeTurkishPhoneDigits,
} from "@/lib/phone-utils";

export type CustomerLookupResult = {
  fullName: string;
  email: string;
  contactChannelId: string | null;
  contactChannelName: string | null;
  hasPreviousReservation: boolean;
  /** Sadakat Programı üyesi değilse 0. */
  loyaltyDiscountRate: number;
  source: "customer" | "booking";
};

export async function lookupCustomerByPhone(
  phone: string
): Promise<CustomerLookupResult | null> {
  const stored = normalizeStoredTurkishPhone(phone);
  const digits = normalizeTurkishPhoneDigits(phone);
  if (!digits || digits.length < 10) return null;

  const tail = digits.slice(-10);
  const phoneMatch = {
    OR: [{ guestPhone: stored }, { guestPhone: { contains: tail } }],
  };

  const [customerHits, memberHits] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "Customer"
      WHERE active = true
        AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${tail}
      ORDER BY "updatedAt" DESC
      LIMIT 1
    `,
    prisma.$queryRaw<Array<{ id: string; customerId: string | null }>>`
      SELECT id, "customerId"
      FROM "MemberAccount"
      WHERE active = true
        AND "membershipAcceptedAt" IS NOT NULL
        AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${tail}
      ORDER BY "updatedAt" DESC
      LIMIT 1
    `,
  ]);

  const customerId = memberHits[0]?.customerId || customerHits[0]?.id || "";
  const customer = customerId
    ? await prisma.customer.findUnique({
        where: { id: customerId },
        select: {
          id: true,
          fullName: true,
          email: true,
          contactChannelId: true,
          contactChannel: { select: { name: true } },
          tags: { select: { tag: { select: { name: true } } } },
          memberAccount: {
            select: {
              id: true,
              active: true,
              membershipAcceptedAt: true,
              completedStays: true,
              loyaltyTier: true,
              fullName: true,
            },
          },
        },
      })
    : null;

  const memberFromPhone = memberHits[0]
    ? await prisma.memberAccount.findUnique({
        where: { id: memberHits[0].id },
        select: {
          id: true,
          active: true,
          membershipAcceptedAt: true,
          completedStays: true,
          loyaltyTier: true,
          fullName: true,
        },
      })
    : null;
  const member =
    memberFromPhone?.active && memberFromPhone.membershipAcceptedAt
      ? memberFromPhone
      : customer?.memberAccount?.active && customer.memberAccount.membershipAcceptedAt
        ? customer.memberAccount
        : null;

  if (customer || member) {
    const openReservations = await prisma.booking.count({
      where: customer
        ? { OR: [{ customerId: customer.id }, phoneMatch] }
        : phoneMatch,
    });

    const isLoyaltyMember = Boolean(member);
    const stayTier = resolveCustomerLoyaltyTier(
      resolveCustomerStayCount({
        bookingCount: member?.completedStays ?? 0,
        tags: customer?.tags.map((entry) => entry.tag) ?? [],
      })
    );
    const tier = member ? higherLoyaltyTier(stayTier, member.loyaltyTier) : stayTier;
    const loyaltyDiscountRate = isLoyaltyMember
      ? LOYALTY_TIER_META[tier].voucherPercent
      : 0;

    return {
      fullName: customer?.fullName || member?.fullName || "",
      email: customer?.email ?? "",
      contactChannelId: customer?.contactChannelId ?? null,
      contactChannelName: customer?.contactChannel?.name ?? null,
      hasPreviousReservation: openReservations > 0,
      loyaltyDiscountRate,
      source: "customer",
    };
  }

  const booking = await prisma.booking.findFirst({
    where: phoneMatch,
    orderBy: { createdAt: "desc" },
    select: {
      guestName: true,
      guestEmail: true,
    },
  });

  if (!booking) return null;

  // Rezervasyon eşleşmesi tek başına sadakat indirimi açmaz.
  return {
    fullName: booking.guestName,
    email: normalizeGuestEmail(booking.guestEmail),
    contactChannelId: null,
    contactChannelName: null,
    hasPreviousReservation: true,
    loyaltyDiscountRate: 0,
    source: "booking",
  };
}

/** Sadakat üyeliği kabul edilmiş, aktif hesap. Telefon üye kaydında veya bağlı müşteride olabilir. */
export async function isActiveLoyaltyMemberPhone(phone: string) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (!digits || digits.length < 10) return false;

  const tail = digits.slice(-10);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT m.id
    FROM "MemberAccount" m
    LEFT JOIN "Customer" c ON c.id = m."customerId"
    WHERE m.active = true
      AND m."membershipAcceptedAt" IS NOT NULL
      AND (
        right(regexp_replace(m.phone, '\\D', '', 'g'), 10) = ${tail}
        OR (
          c.active = true
          AND right(regexp_replace(c.phone, '\\D', '', 'g'), 10) = ${tail}
        )
      )
    LIMIT 1
  `;
  return rows.length > 0;
}
