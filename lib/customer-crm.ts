import { prisma } from "@/lib/db";
import { normalizeGuestEmail } from "@/lib/booking-guest-contact";
import {
  isPhoneNumberLabel,
  normalizeStoredTurkishPhone,
  normalizeTurkishPhoneDigits,
  phoneLabelToStored,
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

/** Ad alanında 3 veya daha fazla noktadan oluşan yer tutucu (... / ......). */
export function isDottedPlaceholderName(name: string) {
  const trimmed = name.trim();
  const dots = trimmed.replace(/[^.]/g, "").length;
  if (dots < 3) return false;
  return trimmed.replace(/[.\s]/g, "").length === 0;
}

function personNameScore(name: string) {
  const trimmed = name.trim();
  if (trimmed.length < 2 || isDottedPlaceholderName(trimmed)) return 0;
  const folded = trimmed.toLocaleLowerCase("tr-TR");
  if (folded === "misafir" || folded === "kara liste") return 0;
  const letters = trimmed.replace(/[\d\s+\-().]/g, "");
  if (letters.length < 2) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function chooseCustomerName(current: string, incoming: string) {
  const next = isDottedPlaceholderName(incoming) ? "" : incoming.trim();
  const prev = isDottedPlaceholderName(current) ? "" : current.trim();
  if (personNameScore(next) > personNameScore(prev)) return next;
  return prev || next;
}

function phoneIdentity(phone: string) {
  const stored = phoneLabelToStored(phone) || normalizeStoredTurkishPhone(phone);
  const full = stored.replace(/\D/g, "");
  if (full.length < 8) return null;
  const turkish =
    (full.startsWith("90") && full.length >= 12) ||
    (full.startsWith("0") && full.length === 11) ||
    (full.startsWith("5") && full.length === 10);
  return { full, national: turkish ? full.slice(-10) : full, turkish };
}

export async function findCustomersByPhone(phone: string) {
  const identity = phoneIdentity(phone);
  if (!identity) return [];
  return customersForIdentity(identity);
}

async function customersForIdentity(identity: {
  full: string;
  national: string;
  turkish: boolean;
}) {
  const rows = identity.turkish
    ? await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM "Customer"
        WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${identity.national}
          AND (
            regexp_replace(phone, '\\D', '', 'g') LIKE '90%'
            OR regexp_replace(phone, '\\D', '', 'g') LIKE '0%'
            OR length(regexp_replace(phone, '\\D', '', 'g')) = 10
          )
        ORDER BY "createdAt" ASC
      `
    : await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM "Customer"
        WHERE regexp_replace(phone, '\\D', '', 'g') = ${identity.full}
        ORDER BY "createdAt" ASC
      `;
  if (rows.length === 0) return [];
  const found = await prisma.customer.findMany({
    where: { id: { in: rows.map((row) => row.id) } },
  });
  const order = new Map(rows.map((row, index) => [row.id, index]));
  return found.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

async function keeperRank(customerId: string) {
  const [bookings, tags, member] = await Promise.all([
    prisma.booking.count({ where: { customerId } }),
    prisma.customerTagOnCustomer.count({ where: { customerId } }),
    prisma.memberAccount.count({ where: { customerId } }),
  ]);
  return member * 1_000_000 + bookings * 100 + tags;
}

async function mergeIntoKeeper(
  keeper: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    contactChannelId: string | null;
    firstContactAt: Date | null;
    active: boolean;
    blacklisted: boolean;
    createdAt: Date;
  },
  duplicate: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    contactChannelId: string | null;
    firstContactAt: Date | null;
    active: boolean;
    blacklisted: boolean;
  }
) {
  const duplicateTags = await prisma.customerTagOnCustomer.findMany({
    where: { customerId: duplicate.id },
    select: { tagId: true },
  });
  const keeperMember = await prisma.memberAccount.findUnique({
    where: { customerId: keeper.id },
    select: { id: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id: keeper.id },
      data: {
        fullName: chooseCustomerName(keeper.fullName, duplicate.fullName),
        phone: normalizeStoredTurkishPhone(keeper.phone || duplicate.phone),
        email: keeper.email.trim() || duplicate.email.trim(),
        contactChannelId: keeper.contactChannelId || duplicate.contactChannelId,
        firstContactAt:
          keeper.firstContactAt && duplicate.firstContactAt
            ? keeper.firstContactAt < duplicate.firstContactAt
              ? keeper.firstContactAt
              : duplicate.firstContactAt
            : keeper.firstContactAt ?? duplicate.firstContactAt,
        active: keeper.active || duplicate.active,
        blacklisted: keeper.blacklisted || duplicate.blacklisted,
      },
    });
    await tx.booking.updateMany({
      where: { customerId: duplicate.id },
      data: { customerId: keeper.id },
    });
    await tx.bulkWhatsappOutboundMessage.updateMany({
      where: { customerId: duplicate.id },
      data: { customerId: keeper.id },
    });
    if (!keeperMember) {
      await tx.memberAccount.updateMany({
        where: { customerId: duplicate.id },
        data: { customerId: keeper.id },
      });
    }
    if (duplicateTags.length > 0) {
      await tx.customerTagOnCustomer.createMany({
        data: duplicateTags.map((tag) => ({ customerId: keeper.id, tagId: tag.tagId })),
        skipDuplicates: true,
      });
    }
    await tx.customer.delete({ where: { id: duplicate.id } });
  });
}

type MergeableCustomer = {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  contactChannelId: string | null;
  firstContactAt: Date | null;
  active: boolean;
  blacklisted: boolean;
  createdAt: Date;
};

/** Aynı telefonun kopyalarını en dolu kayıtta birleştirir. */
export async function mergeCustomerGroup(customers: MergeableCustomer[]) {
  if (customers.length === 0) return null;
  if (customers.length === 1) return customers[0] ?? null;

  const ranked = await Promise.all(
    customers.map(async (customer) => ({
      customer,
      rank: await keeperRank(customer.id),
    }))
  );
  ranked.sort(
    (a, b) => b.rank - a.rank || a.customer.createdAt.getTime() - b.customer.createdAt.getTime()
  );
  let keeper = ranked[0]!.customer;
  for (const item of ranked.slice(1)) {
    await mergeIntoKeeper(keeper, item.customer);
    const fresh = await prisma.customer.findUnique({ where: { id: keeper.id } });
    if (fresh) keeper = fresh;
  }
  return keeper;
}

export async function findCustomerByPhone(phone: string) {
  const matches = await findCustomersByPhone(phone);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0] ?? null;
  return mergeCustomerGroup(matches);
}

export async function mergeAllDuplicateCustomers() {
  const rows = await prisma.$queryRaw<Array<{ tail: string; turkish: boolean }>>`
    WITH norm AS (
      SELECT regexp_replace(phone, '\\D', '', 'g') AS digits
      FROM "Customer"
      WHERE length(regexp_replace(phone, '\\D', '', 'g')) >= 8
    ),
    keyed AS (
      SELECT
        CASE
          WHEN digits ~ '^90' AND length(digits) >= 12 THEN right(digits, 10)
          WHEN digits ~ '^0' AND length(digits) = 11 THEN right(digits, 10)
          WHEN length(digits) = 10 AND digits ~ '^5' THEN digits
          ELSE digits
        END AS tail,
        CASE
          WHEN digits ~ '^90' AND length(digits) >= 12 THEN true
          WHEN digits ~ '^0' AND length(digits) = 11 THEN true
          WHEN length(digits) = 10 AND digits ~ '^5' THEN true
          ELSE false
        END AS turkish
      FROM norm
    )
    SELECT tail, turkish
    FROM keyed
    GROUP BY tail, turkish
    HAVING count(*) > 1
  `;
  let removed = 0;
  for (const row of rows) {
    const matches = await customersForIdentity({
      full: row.tail,
      national: row.tail,
      turkish: row.turkish === true,
    });
    if (matches.length < 2) continue;
    await mergeCustomerGroup(matches);
    removed += matches.length - 1;
  }
  return { groups: rows.length, removed };
}

function sameStoredPhone(left: string, right: string) {
  const compact = (value: string) => {
    const digits = value.replace(/\D/g, "");
    if (digits.startsWith("90") && digits.length >= 12) return digits.slice(2);
    if (digits.startsWith("0") && digits.length === 11) return digits.slice(1);
    return digits;
  };
  const a = compact(left);
  const b = compact(right);
  return a.length >= 8 && a === b;
}

/**
 * Telefonu boş olup adı numara olan kayıtlarda adı siler, numarayı telefon alanına yazar.
 * Aynı numara başka kayıtta varsa yeni satır açmaz, mevcut kayda birleştirir.
 */
export async function movePhoneNamesToPhoneField() {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM "Customer"
    WHERE length(regexp_replace(phone, '\\D', '', 'g')) < 8
      AND length(regexp_replace("fullName", '\\D', '', 'g')) >= 8
      AND length(regexp_replace("fullName", '[^[:alpha:]]', '', 'g')) < 2
  `;

  let moved = 0;
  let merged = 0;
  for (const row of rows) {
    const customer = await prisma.customer.findUnique({ where: { id: row.id } });
    if (!customer || customer.phone.replace(/\D/g, "").length >= 8) continue;
    const phone = phoneLabelToStored(customer.fullName);
    if (!phone) continue;

    const holder = (await findCustomersByPhone(phone)).find(
      (item) => item.id !== customer.id && sameStoredPhone(item.phone, phone)
    );

    if (holder) {
      await prisma.customer.update({
        where: { id: customer.id },
        data: { phone, fullName: "" },
      });
      const survivor = await mergeCustomerGroup([
        holder,
        { ...customer, phone, fullName: "" },
      ]);
      if (survivor && isPhoneNumberLabel(survivor.fullName)) {
        await prisma.customer.update({
          where: { id: survivor.id },
          data: { fullName: "" },
        });
      }
      merged += 1;
      continue;
    }

    await prisma.customer.update({
      where: { id: customer.id },
      data: { phone, fullName: "" },
    });
    moved += 1;
  }

  return { seen: rows.length, moved, merged };
}

/** Noktadan oluşan müşteri adını siler. Telefon ve kayıt durur. */
export async function clearDottedCustomerNames() {
  const cleared = await prisma.$executeRaw`
    UPDATE "Customer"
    SET "fullName" = ''
    WHERE length(regexp_replace("fullName", '[^.]', '', 'g')) >= 3
      AND regexp_replace("fullName", '[.\\s]', '', 'g') = ''
  `;
  return { cleared: Number(cleared) };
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

  const trimmedName = input.fullName.trim();
  const fullName = isDottedPlaceholderName(trimmedName) ? "" : trimmedName || "Misafir";
  const email = normalizeEmail(input.email);
  const firstContactAt = input.firstContactAt ?? new Date();

  const existing = await findCustomerByPhone(phone);

  if (existing) {
    const updated = await prisma.customer.update({
      where: { id: existing.id },
      data: {
        fullName: chooseCustomerName(existing.fullName, fullName),
        phone: phone || existing.phone,
        email: email || existing.email,
        contactChannelId: existing.contactChannelId || input.contactChannelId,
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
  if (isDottedPlaceholderName(trimmed)) return false;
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
  const rawName = input.fullName.trim();
  const phone = phoneLabelToStored(input.phone ?? "") || phoneLabelToStored(rawName);
  const fullName = isUsableConversationName(rawName) ? rawName : "";

  if (phone) {
    const existing = await findCustomerByPhone(phone);
    if (existing && sameStoredPhone(existing.phone, phone)) {
      const nextName = fullName
        ? chooseCustomerName(existing.fullName, fullName)
        : isPhoneNumberLabel(existing.fullName) || isDottedPlaceholderName(existing.fullName)
          ? ""
          : existing.fullName;
      const updated = await prisma.customer.update({
        where: { id: existing.id },
        data: {
          fullName: nextName,
          phone,
          contactChannelId: existing.contactChannelId || input.contactChannelId,
          active: true,
        },
      });
      return { created: false, id: updated.id };
    }

    const created = await prisma.customer.create({
      data: {
        fullName,
        phone,
        email: "",
        contactChannelId: input.contactChannelId,
        firstContactAt: input.firstContactAt ?? new Date(),
        active: true,
      },
    });
    return { created: true, id: created.id };
  }

  if (!fullName) return null;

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
  const title = input.title.trim();
  const names = commentChannel
    ? [...new Set(senders)]
    : [title || senders.find((name) => isUsableConversationName(name) || isPhoneNumberLabel(name)) || ""];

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

export async function syncCustomerFromAssistantOffer(input: {
  fullName: string;
  phone: string;
  firstContactAt?: Date;
}): Promise<CustomerCrmUpsertResult | null> {
  return upsertCustomerByPhone({
    fullName: input.fullName.trim() || "Misafir",
    phone: input.phone,
    contactChannelId: "channel_whatsapp",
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
