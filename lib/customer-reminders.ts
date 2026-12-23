import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isBlacklistedContact } from "@/lib/customer-blacklist";
import { getRegionIdsForFilter } from "@/lib/queries/region-tree";
import { getStayNightKeys } from "@/lib/stay-quote";
import {
  classifyReminderReply,
  followUpFitsBeforeStay,
  optionsFollowUpMessage,
  priceReadyMessage,
  seasonPriceReadyMessage,
  seasonWatchStage,
  seasonWatchYear,
  REMINDER_DECLINE_REPLY,
  REMINDER_POSTPONE_REPLY,
  reminderAtHour,
  stayStillAhead,
} from "@/lib/customer-reminder-rules";
import {
  parseVillaIdNote,
  villaIdNote,
  villaStayHasPrice,
  villaYearHasPrice,
} from "@/lib/tatil-assistant-villa-request";
import { hasRecentPaymentInfo } from "@/lib/tatil-assistant-guest-notice";
import { sendAssistantWhatsAppMessage } from "@/lib/tatil-assistant-whatsapp";
import { buildFlowReply, resolveFlowStep } from "@/lib/tatil-assistant-flow";
import type { AssistantSearchState } from "@/lib/tatil-assistant-types";
import { dbDateToDateKey } from "@/lib/villa-period-calendar";

const OPEN_STATUSES = ["scheduled", "awaiting_reply"];

function regionLabelOf(state: AssistantSearchState) {
  const trail = state.regionTrail;
  return trail?.mahalle?.name || trail?.ilce?.name || trail?.il?.name || "";
}

async function findOpen(conversationId: string, kind: "options" | "price") {
  return prisma.customerReminder.findFirst({
    where: { conversationId, kind, status: { in: OPEN_STATUSES } },
    orderBy: { updatedAt: "desc" },
  });
}

async function closeOpen(
  conversationId: string,
  kind: "options" | "price" | "all",
  reason: string
) {
  await prisma.customerReminder.updateMany({
    where: {
      conversationId,
      status: { in: OPEN_STATUSES },
      ...(kind === "all" ? {} : { kind }),
    },
    data: { status: "closed", closedReason: reason, nextRunAt: null },
  });
}

function guestFields(input: {
  phone?: string | null;
  guestName?: string | null;
  searchState: AssistantSearchState;
}) {
  return {
    guestName: (input.guestName || input.searchState.guestName || "").trim(),
    guestPhone: (input.phone || input.searchState.guestPhone || "").trim(),
    checkIn: input.searchState.checkIn ?? "",
    checkOut: input.searchState.checkOut ?? "",
    regionLabel: regionLabelOf(input.searchState),
    regionSlugs: input.searchState.regionSlugs ?? [],
    villaLabel: (input.searchState.requestedVillaName || "").trim(),
    lastMessageAt: new Date(),
  };
}

/** Seçenek gittiyse 2 gün sonraki saat 11:00 için tek hatırlatma planla. */
export async function scheduleOptionsReminder(input: {
  conversationId: string;
  phone?: string | null;
  guestName?: string | null;
  searchState: AssistantSearchState;
}) {
  const phone = (input.phone || input.searchState.guestPhone || "").trim();
  if (!phone) return;
  const checkIn = input.searchState.checkIn ?? "";
  if (!stayStillAhead(checkIn)) return;
  const nextRunAt = reminderAtHour(new Date(), 2, 11);
  if (!followUpFitsBeforeStay(checkIn, nextRunAt)) return;

  await closeOpen(input.conversationId, "price", "offered");
  const fields = guestFields(input);
  const existing = await findOpen(input.conversationId, "options");
  const data = {
    ...fields,
    kind: "options",
    status: "scheduled",
    stage: "first",
    nextRunAt,
    closedReason: "",
    note: "",
    sentCount: 0,
  };
  if (existing) {
    await prisma.customerReminder.update({ where: { id: existing.id }, data });
    return;
  }
  await prisma.customerReminder.create({
    data: { ...data, conversationId: input.conversationId, sentCount: 0 },
  });
}

/** Fiyatı olmayan talep, fiyat girilince haber verilsin diye bekletilir. */
export async function schedulePriceReminder(input: {
  conversationId: string;
  phone?: string | null;
  guestName?: string | null;
  searchState: AssistantSearchState;
  seasonYear?: string;
}) {
  const phone = (input.phone || input.searchState.guestPhone || "").trim();
  if (!phone) return;
  const slugs = input.searchState.regionSlugs ?? [];
  const villaId = (input.searchState.requestedVillaId || "").trim();
  if (
    (!slugs.length && !villaId) ||
    !input.searchState.checkIn ||
    !input.searchState.checkOut
  ) {
    return;
  }
  await closeOpen(input.conversationId, "options", "price_wait");
  const fields = guestFields(input);
  const existing = await findOpen(input.conversationId, "price");
  const year =
    input.seasonYear ||
    (/^\d{4}/.exec(input.searchState.checkIn || "")?.[0] ?? "");
  const data = {
    ...fields,
    kind: "price",
    status: "scheduled",
    stage: year ? seasonWatchStage(year) : "wait",
    nextRunAt: null,
    closedReason: "",
    note: villaIdNote(villaId),
  };
  if (existing) {
    await prisma.customerReminder.update({ where: { id: existing.id }, data });
    return;
  }
  await prisma.customerReminder.create({
    data: { ...data, conversationId: input.conversationId },
  });
}

export async function syncReminderFromAssistantTurn(input: {
  conversationId: string;
  phone?: string | null;
  guestName?: string | null;
  searchState: AssistantSearchState;
  offeredCount: number;
  priceGap: boolean;
}) {
  if (input.offeredCount > 0) {
    await scheduleOptionsReminder(input);
    return;
  }
  if (input.priceGap) await schedulePriceReminder(input);
}

async function saveAssistantNote(conversationId: string, content: string) {
  await prisma.tatilAssistantMessage.create({
    data: {
      conversationId,
      role: "assistant",
      content,
      metadata: { reminder: true },
    },
  });
}

/** Gelen yazışma vazgeçme veya erteleme ise sabit cevap döner. Değilse saati günceller. */
export async function handleReminderOnInbound(input: {
  conversationId: string;
  userText: string;
  sentVillaCount: number;
}): Promise<string | null> {
  const decision = classifyReminderReply(input.userText);
  if (!decision) {
    await noteCustomerStillTalking(input.conversationId);
    return null;
  }

  const open = await prisma.customerReminder.findMany({
    where: { conversationId: input.conversationId, status: { in: OPEN_STATUSES } },
  });
  const offered = input.sentVillaCount > 0;
  const hasOptions = open.some((item) => item.kind === "options") || offered;
  const hasAny = open.length > 0 || offered;
  if (decision === "decline" && !hasAny) return null;
  if (decision === "postpone" && !hasOptions) return null;

  if (decision === "decline") {
    await closeOpen(input.conversationId, "all", "declined");
    return REMINDER_DECLINE_REPLY;
  }

  const options = open.find((item) => item.kind === "options");
  const nextRunAt = reminderAtHour(new Date(), 7, 11);
  if (options) {
    if (options.checkIn && !followUpFitsBeforeStay(options.checkIn, nextRunAt)) {
      await closeOpen(input.conversationId, "options", "stay_started");
    } else {
      await prisma.customerReminder.update({
        where: { id: options.id },
        data: {
          status: "scheduled",
          stage: "week",
          nextRunAt,
          lastMessageAt: new Date(),
          closedReason: "",
          note: "",
        },
      });
    }
    return REMINDER_POSTPONE_REPLY;
  }

  const conversation = await prisma.tatilAssistantConversation.findUnique({
    where: { id: input.conversationId },
    select: { searchState: true, guestPhone: true, guestName: true },
  });
  const state = (conversation?.searchState ?? {}) as AssistantSearchState;
  const checkIn = state.checkIn ?? "";
  if (stayStillAhead(checkIn) && followUpFitsBeforeStay(checkIn, nextRunAt)) {
    await prisma.customerReminder.create({
      data: {
        conversationId: input.conversationId,
        kind: "options",
        status: "scheduled",
        stage: "week",
        guestName: state.guestName || conversation?.guestName || "",
        guestPhone: state.guestPhone || conversation?.guestPhone || "",
        checkIn,
        checkOut: state.checkOut ?? "",
        regionLabel: regionLabelOf(state),
        regionSlugs: state.regionSlugs ?? [],
        nextRunAt,
        lastMessageAt: new Date(),
      },
    });
  }
  return REMINDER_POSTPONE_REPLY;
}

async function noteCustomerStillTalking(conversationId: string) {
  const open = await findOpen(conversationId, "options");
  if (!open) return;
  if (open.status === "awaiting_reply") {
    await prisma.customerReminder.update({
      where: { id: open.id },
      data: { status: "closed", closedReason: "answered", nextRunAt: null },
    });
    return;
  }
  if (open.stage !== "first" || open.status !== "scheduled") return;
  const nextRunAt = reminderAtHour(new Date(), 2, 11);
  if (open.checkIn && !followUpFitsBeforeStay(open.checkIn, nextRunAt)) {
    await prisma.customerReminder.update({
      where: { id: open.id },
      data: { status: "closed", closedReason: "stay_started", nextRunAt: null },
    });
    return;
  }
  await prisma.customerReminder.update({
    where: { id: open.id },
    data: { lastMessageAt: new Date(), nextRunAt },
  });
}

async function deliverReminderText(input: {
  id: string;
  conversationId: string;
  guestPhone: string;
  text: string;
}) {
  if (await isBlacklistedContact({ phone: input.guestPhone })) {
    await prisma.customerReminder.update({
      where: { id: input.id },
      data: { status: "closed", closedReason: "blacklist", nextRunAt: null },
    });
    return false;
  }
  await sendAssistantWhatsAppMessage(input.guestPhone, input.text);
  await saveAssistantNote(input.conversationId, input.text);
  return true;
}

export async function runOptionsFollowUps(now = new Date()) {
  const due = await prisma.customerReminder.findMany({
    where: {
      kind: "options",
      status: "scheduled",
      nextRunAt: { lte: now },
    },
    orderBy: { nextRunAt: "asc" },
    take: 40,
  });
  let sent = 0;
  let closed = 0;
  for (const item of due) {
    if (!stayStillAhead(item.checkIn, now)) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: { status: "closed", closedReason: "stay_started", nextRunAt: null },
      });
      closed += 1;
      continue;
    }
    const phone = item.guestPhone.trim();
    if (!phone) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: { note: "Telefon yok" },
      });
      continue;
    }
    if (await hasRecentPaymentInfo(phone)) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: {
          status: "closed",
          closedReason: "prepayment_shared",
          nextRunAt: null,
        },
      });
      closed += 1;
      continue;
    }
    const stage = item.stage === "week" ? "week" : "first";
    const text = optionsFollowUpMessage(item.id, stage);
    try {
      const delivered = await deliverReminderText({
        id: item.id,
        conversationId: item.conversationId,
        guestPhone: phone,
        text,
      });
      if (!delivered) {
        closed += 1;
        continue;
      }
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: {
          status: "awaiting_reply",
          lastSentAt: now,
          nextRunAt: null,
          sentCount: { increment: 1 },
          note: "",
        },
      });
      sent += 1;
      await new Promise((resolve) => setTimeout(resolve, 700));
    } catch (error) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: {
          note: error instanceof Error ? error.message.slice(0, 180) : "Gönderilemedi",
        },
      });
    }
  }
  return { due: due.length, sent, closed };
}

async function quotedStayHasPrice(input: {
  regionSlugs: string[];
  checkIn: string;
  checkOut: string;
}) {
  const nights = getStayNightKeys(input.checkIn, input.checkOut);
  if (nights.length === 0) return false;
  const regionIds = new Set<string>();
  for (const slug of input.regionSlugs) {
    const ids = await getRegionIdsForFilter(slug);
    ids?.forEach((id) => regionIds.add(id));
  }
  if (regionIds.size === 0) return false;
  const villas = await prisma.villa.findMany({
    where: { active: true, regionId: { in: [...regionIds] } },
    select: { id: true },
  });
  if (villas.length === 0) return false;
  const days = await prisma.villaPricePeriodDay.findMany({
    where: {
      villaId: { in: villas.map((villa) => villa.id) },
      date: {
        gte: new Date(`${input.checkIn}T00:00:00.000Z`),
        lt: new Date(`${input.checkOut}T00:00:00.000Z`),
      },
      nightlyPrice: { gt: 0 },
    },
    select: { villaId: true, date: true },
  });
  const nightSet = new Set(nights);
  const covered = new Map<string, Set<string>>();
  for (const day of days) {
    const key = dbDateToDateKey(new Date(day.date));
    if (!nightSet.has(key)) continue;
    const set = covered.get(day.villaId) ?? new Set<string>();
    set.add(key);
    covered.set(day.villaId, set);
  }
  return villas.some((villa) => covered.get(villa.id)?.size === nights.length);
}

async function regionYearHasPrice(regionSlugs: string[], year: string) {
  const start = `${year}-01-01`;
  const endYear = String(Number(year) + 1);
  const regionIds = new Set<string>();
  for (const slug of regionSlugs) {
    const ids = await getRegionIdsForFilter(slug);
    ids?.forEach((id) => regionIds.add(id));
  }
  if (regionIds.size === 0) return false;
  const day = await prisma.villaPricePeriodDay.findFirst({
    where: {
      nightlyPrice: { gt: 0 },
      date: {
        gte: new Date(`${start}T00:00:00.000Z`),
        lt: new Date(`${endYear}-01-01T00:00:00.000Z`),
      },
      villa: { active: true, regionId: { in: [...regionIds] } },
    },
    select: { id: true },
  });
  return Boolean(day);
}

function seasonIntakeState(input: {
  guestName: string;
  guestPhone: string;
  regionLabel: string;
  regionSlugs: string[];
  amenityLabel: string;
  stored: AssistantSearchState;
}): AssistantSearchState {
  const slug = input.regionSlugs[0] || "";
  const amenity = input.amenityLabel.trim();
  return {
    guestName: input.guestName || input.stored.guestName,
    guestPhone: input.guestPhone,
    phoneCollected: true,
    helpAsked: true,
    regionSlugs: input.regionSlugs,
    regionTrail: input.stored.regionTrail ?? {
      mahalle: { name: input.regionLabel || "bölge", slug },
    },
    amenityNames: amenity ? [amenity] : input.stored.amenityNames ?? [],
    amenitiesCollected: true,
    sentVillaIds: [],
    siteKey: input.stored.siteKey,
    publicDomain: input.stored.publicDomain,
    publicBrand: input.stored.publicBrand,
  };
}

function datesClearedState(state: AssistantSearchState): AssistantSearchState {
  const next: AssistantSearchState = { ...state, helpAsked: true, phoneCollected: true };
  delete next.checkIn;
  delete next.checkOut;
  delete next.awaitingNights;
  delete next.pendingConfirm;
  delete next.confirmQueue;
  next.askedNetDates = false;
  next.sentVillaIds = [];
  return next;
}

export async function runPriceWatches() {
  const waiting = await prisma.customerReminder.findMany({
    where: { kind: "price", status: "scheduled" },
    orderBy: { updatedAt: "asc" },
    take: 30,
  });
  let sent = 0;
  for (const item of waiting) {
    const seasonYear = seasonWatchYear(item.stage);
    const watchedVillaId = parseVillaIdNote(item.note);
    if (!item.regionSlugs.length && !watchedVillaId) continue;
    if (!seasonYear && (!item.checkIn || !item.checkOut)) continue;
    const ready = watchedVillaId
      ? seasonYear
        ? await villaYearHasPrice(watchedVillaId, seasonYear)
        : await villaStayHasPrice(watchedVillaId, item.checkIn, item.checkOut)
      : seasonYear
        ? await regionYearHasPrice(item.regionSlugs, seasonYear)
        : await quotedStayHasPrice({
            regionSlugs: item.regionSlugs,
            checkIn: item.checkIn,
            checkOut: item.checkOut,
          });
    if (!ready) continue;
    const conversation = await prisma.tatilAssistantConversation.findUnique({
      where: { id: item.conversationId },
      select: { guestPhone: true, searchState: true },
    });
    const phone = item.guestPhone.trim() || conversation?.guestPhone?.trim() || "";
    if (!phone) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: { note: "Telefon yok" },
      });
      continue;
    }
    if (await hasRecentPaymentInfo(phone)) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: {
          status: "closed",
          closedReason: "prepayment_shared",
          nextRunAt: null,
        },
      });
      continue;
    }
    const place = seasonYear
      ? item.regionLabel || "bölge"
      : item.villaLabel || item.regionLabel || "bölge";
    const stored = (conversation?.searchState ?? {}) as AssistantSearchState;
    const searchState = seasonYear
      ? seasonIntakeState({
          guestName: item.guestName,
          guestPhone: phone,
          regionLabel: item.regionLabel,
          regionSlugs: item.regionSlugs,
          amenityLabel: item.villaLabel,
          stored,
        })
      : datesClearedState({
          ...stored,
          guestPhone: phone,
          regionSlugs: stored.regionSlugs?.length ? stored.regionSlugs : item.regionSlugs,
        });
    const text = seasonYear
      ? seasonPriceReadyMessage(
          place,
          seasonYear,
          buildFlowReply(resolveFlowStep(searchState), searchState)
        )
      : priceReadyMessage(place);
    try {
      const delivered = await deliverReminderText({
        id: item.id,
        conversationId: item.conversationId,
        guestPhone: phone,
        text,
      });
      if (!delivered) continue;
      await prisma.tatilAssistantConversation.update({
        where: { id: item.conversationId },
        data: {
          guestPhone: phone,
          searchState: searchState as Prisma.InputJsonValue,
        },
      });
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: {
          status: "closed",
          closedReason: "price_notified",
          lastSentAt: new Date(),
          nextRunAt: null,
          sentCount: { increment: 1 },
          note: "",
        },
      });
      sent += 1;
      await new Promise((resolve) => setTimeout(resolve, 700));
    } catch (error) {
      await prisma.customerReminder.update({
        where: { id: item.id },
        data: {
          note: error instanceof Error ? error.message.slice(0, 180) : "Gönderilemedi",
        },
      });
    }
  }
  return { waiting: waiting.length, sent };
}

export function priceGapReply(reply: string) {
  return (
    reply.includes("henüz fiyat bilgisi") ||
    reply.includes("fiyatlar henüz belirlenmedi") ||
    reply.includes("Fiyat Bilgisi geldiğinde")
  );
}
