import { prisma } from "@/lib/db";
import { normalizeGuestEmail } from "@/lib/booking-guest-contact";
import {
  normalizeStoredTurkishPhone,
  normalizeTurkishPhoneDigits,
} from "@/lib/phone-utils";
import { CRM_CONTACT_CHANNEL_IDS, CRM_TAG_NAMES } from "@/lib/customer-crm-channels";

export type CustomerCrmUpsertInput = {
  fullName: string;
  phone: string;
  email?: string;
  contactChannelId: string;
  firstContactAt?: Date;
};

export type CustomerCrmUpsertResult = {
  created: boolean;
  id: string;
};

function normalizeEmail(email?: string): string {
  if (!email?.trim()) return "";
  return normalizeGuestEmail(email) ?? email.trim().toLowerCase();
}

export async function findCustomerByPhone(phone: string) {
  const stored = normalizeStoredTurkishPhone(phone);
  const digits = normalizeTurkishPhoneDigits(phone);
  if (!digits || digits.length < 10) return null;

  return prisma.customer.findFirst({
    where: {
      OR: [{ phone: stored }, { phone: { endsWith: digits } }],
    },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Telefon numarasına göre müşteri oluşturur veya mevcut kaydı günceller.
 * İlk ulaşım kanalı ve ilk kayıt zamanı yalnızca yeni kayıtta set edilir.
 */
export async function upsertCustomerByPhone(
  input: CustomerCrmUpsertInput
): Promise<CustomerCrmUpsertResult | null> {
  const phone = normalizeStoredTurkishPhone(input.phone);
  const digits = normalizeTurkishPhoneDigits(input.phone);
  if (!phone || digits.length < 10) return null;

  const fullName = input.fullName.trim() || "Misafir";
  const email = normalizeEmail(input.email);
  const firstContactAt = input.firstContactAt ?? new Date();

  const existing = await findCustomerByPhone(phone);

  if (existing) {
    const updated = await prisma.customer.update({
      where: { id: existing.id },
      data: {
        fullName: fullName || existing.fullName,
        phone: phone || existing.phone,
        email: email || existing.email,
        active: true,
      },
    });
    return { created: false, id: updated.id };
  }

  const created = await prisma.customer.create({
    data: {
      fullName,
      phone,
      email,
      contactChannelId: input.contactChannelId,
      firstContactAt,
      active: true,
    },
  });

  return { created: true, id: created.id };
}

const GENERIC_CONVERSATION_NAMES = new Set([
  "misafir",
  "messenger",
  "instagram",
  "facebook yorumu",
  "instagram gönderisi",
  "instagram gonderisi",
  "isimsiz sohbet",
  "facebook lead",
]);

function isUsableConversationName(fullName: string) {
  const trimmed = fullName.trim();
  if (trimmed.length < 2) return false;
  const folded = trimmed.toLocaleLowerCase("tr-TR");
  if (GENERIC_CONVERSATION_NAMES.has(folded)) return false;
  if (/^\d[\d\s+()-]*$/.test(trimmed)) return false;
  return true;
}

/**
 * Görüşülen kişiyi müşteri listesine yazar.
 * Telefon varsa numaradan eşler; yoksa aynı ada bakıp yeni kayıt açar.
 */
export async function ensureConversationCustomer(input: {
  fullName: string;
  phone?: string;
  contactChannelId: string;
  firstContactAt?: Date;
}): Promise<CustomerCrmUpsertResult | null> {
  const fullName = input.fullName.trim();
  if (!isUsableConversationName(fullName)) return null;

  const digits = normalizeTurkishPhoneDigits(input.phone ?? "");
  if (digits.length >= 10 && digits.startsWith("5")) {
    const named = await prisma.customer.findFirst({
      where: { fullName: { equals: fullName, mode: "insensitive" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, phone: true },
    });
    if (named && normalizeTurkishPhoneDigits(named.phone).length < 10) {
      const updated = await prisma.customer.update({
        where: { id: named.id },
        data: {
          phone: normalizeStoredTurkishPhone(digits),
          active: true,
        },
      });
      return { created: false, id: updated.id };
    }
    return upsertCustomerByPhone({
      fullName,
      phone: digits,
      contactChannelId: input.contactChannelId,
      firstContactAt: input.firstContactAt,
    });
  }

  const existing = await prisma.customer.findFirst({
    where: { fullName: { equals: fullName, mode: "insensitive" } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (existing) return { created: false, id: existing.id };

  const created = await prisma.customer.create({
    data: {
      fullName,
      phone: "",
      email: "",
      contactChannelId: input.contactChannelId,
      firstContactAt: input.firstContactAt ?? new Date(),
      active: true,
    },
  });
  return { created: true, id: created.id };
}

const INBOX_CONTACT_CHANNELS: Record<string, string> = {
  whatsapp: "channel_whatsapp",
  instagram: "channel_instagram",
  "instagram-comments": "channel_instagram",
  messenger: "channel_messenger",
  "facebook-comments": "channel_facebook",
  "facebook-lead": "channel_facebook_lead",
};

async function ensureExtraInboxChannels() {
  await prisma.customerContactChannel.upsert({
    where: { id: "channel_messenger" },
    create: { id: "channel_messenger", name: "Messenger", sortOrder: 7, active: true },
    update: { active: true },
  });
  await prisma.customerContactChannel.upsert({
    where: { id: "channel_facebook" },
    create: { id: "channel_facebook", name: "Facebook", sortOrder: 8, active: true },
    update: { active: true },
  });
}

/** Gelen kutusu görüşmesini müşteri kaydına çevirir. */
export async function registerInboxPeople(input: {
  channel: string;
  title: string;
  senderNames?: string[];
  phone?: string;
  firstContactAt?: Date;
}): Promise<number> {
  const contactChannelId = INBOX_CONTACT_CHANNELS[input.channel] ?? "channel_diger";
  if (contactChannelId === "channel_messenger" || contactChannelId === "channel_facebook") {
    await ensureExtraInboxChannels();
  }

  const senders = (input.senderNames ?? []).map((name) => name.trim()).filter(Boolean);
  const commentChannel =
    input.channel === "facebook-comments" || input.channel === "instagram-comments";
  const namedTitle = isUsableConversationName(input.title) ? input.title.trim() : "";
  const names = commentChannel
    ? [...new Set(senders)]
    : [namedTitle || senders.find((name) => isUsableConversationName(name)) || ""];

  let created = 0;
  for (const fullName of names) {
    const result = await ensureConversationCustomer({
      fullName,
      phone: input.phone,
      contactChannelId,
      firstContactAt: input.firstContactAt,
    });
    if (result?.created) created += 1;
  }
  return created;
}

export async function ensureCustomerTag(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return null;

  return prisma.customerTag.upsert({
    where: { name: trimmed },
    create: { name: trimmed },
    update: { active: true },
  });
}

export async function assignCustomerTags(
  customerId: string,
  tagNames: string[]
): Promise<void> {
  const uniqueNames = [...new Set(tagNames.map((name) => name.trim()).filter(Boolean))];
  if (uniqueNames.length === 0) return;

  const tags = await Promise.all(uniqueNames.map((name) => ensureCustomerTag(name)));
  const tagIds = tags.filter((tag) => tag != null).map((tag) => tag.id);

  if (tagIds.length === 0) return;

  await prisma.customerTagOnCustomer.createMany({
    data: tagIds.map((tagId) => ({ customerId, tagId })),
    skipDuplicates: true,
  });
}

/**
 * Konaklama sezonu: 01.11.(Y-1) – 31.10.Y → etiket adı Y (ör. 2018).
 */
export function getSeasonTagNameForCheckIn(checkIn: Date | string): string | null {
  const date = typeof checkIn === "string" ? new Date(checkIn) : checkIn;
  if (Number.isNaN(date.getTime())) return null;

  const month = date.getUTCMonth();
  const year = date.getUTCFullYear();
  const seasonYear = month >= 10 ? year + 1 : year;

  if (seasonYear < 2018 || seasonYear > 2026) return null;
  return String(seasonYear);
}

export async function assignConfirmedBookingCustomerTags(input: {
  customerId: string;
  checkIn: Date | string;
}): Promise<void> {
  const tagNames: string[] = [CRM_TAG_NAMES.KONAKLAMA];
  const seasonTag = getSeasonTagNameForCheckIn(input.checkIn);
  if (seasonTag) tagNames.push(seasonTag);

  await assignCustomerTags(input.customerId, tagNames);
}

async function resolveEskiMisafirChannelId(): Promise<string> {
  const channels = await prisma.customerContactChannel.findMany({
    select: { id: true, name: true, active: true },
  });
  const eski = channels.find(
    (item) => item.name.trim().toLocaleLowerCase("tr-TR") === "eski misafir"
  );
  if (eski) {
    if (!eski.active) {
      await prisma.customerContactChannel.update({
        where: { id: eski.id },
        data: { active: true },
      });
    }
    return eski.id;
  }
  const created = await prisma.customerContactChannel.create({
    data: { name: "Eski Misafir", sortOrder: 12, active: true },
  });
  return created.id;
}

export async function syncCustomerFromBookingGuest(input: {
  guestName: string;
  guestEmail?: string;
  guestPhone?: string;
  firstContactAt?: Date;
  assignConfirmedTags?: boolean;
  checkIn?: Date | string;
}): Promise<CustomerCrmUpsertResult | null> {
  const phone = input.guestPhone?.trim() ?? "";
  if (!phone) return null;

  const result = await upsertCustomerByPhone({
    fullName: input.guestName,
    phone,
    email: input.guestEmail,
    contactChannelId: await resolveEskiMisafirChannelId(),
    firstContactAt: input.firstContactAt,
  });

  if (result && input.assignConfirmedTags && input.checkIn) {
    await assignConfirmedBookingCustomerTags({
      customerId: result.id,
      checkIn: input.checkIn,
    });
  }

  return result;
}

export async function syncCustomerFromCallback(input: {
  name: string;
  phone: string;
  firstContactAt?: Date;
}): Promise<CustomerCrmUpsertResult | null> {
  return upsertCustomerByPhone({
    fullName: input.name,
    phone: input.phone,
    contactChannelId: CRM_CONTACT_CHANNEL_IDS.SIZI_ARAYALIM,
    firstContactAt: input.firstContactAt,
  });
}

export async function syncCustomerFromFacebookLead(input: {
  fullName: string;
  phone: string;
  email?: string;
  firstContactAt?: Date;
}): Promise<CustomerCrmUpsertResult | null> {
  return upsertCustomerByPhone({
    fullName: input.fullName || "Facebook Lead",
    phone: input.phone,
    email: input.email,
    contactChannelId: CRM_CONTACT_CHANNEL_IDS.FACEBOOK_LEAD,
    firstContactAt: input.firstContactAt,
  });
}

export async function syncCustomerFromAvailabilitySearch(input: {
  guestName: string;
  phone: string;
  guestEmail?: string;
  contactChannelId?: string;
  firstContactAt?: Date;
}): Promise<CustomerCrmUpsertResult | null> {
  return upsertCustomerByPhone({
    fullName: input.guestName,
    phone: input.phone,
    email: input.guestEmail,
    contactChannelId:
      input.contactChannelId?.trim() || CRM_CONTACT_CHANNEL_IDS.UYGUNLUK_ARA,
    firstContactAt: input.firstContactAt,
  });
}
