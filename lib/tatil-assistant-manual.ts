"use strict";

import { prisma } from "@/lib/db";
import { normalizeTurkishPhoneDigits } from "@/lib/phone-utils";

export const ASSISTANT_STATUS_ACTIVE = "active";
export const ASSISTANT_STATUS_MANUAL = "manual";

export async function findAssistantConversationForPhone(phone: string) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (digits.length < 10) return null;
  return prisma.tatilAssistantConversation.findFirst({
    where: {
      OR: [
        { guestPhone: { contains: digits } },
        { whatsappChatId: { contains: digits } },
      ],
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function isAssistantManualForPhone(phone: string) {
  const conversation = await findAssistantConversationForPhone(phone);
  return conversation?.status === ASSISTANT_STATUS_MANUAL;
}

export async function setAssistantManualForPhone(
  phone: string,
  manual: boolean,
  guestName?: string | null
) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (digits.length < 10) {
    return { ok: false as const, error: "Geçersiz telefon" };
  }
  const existing = await findAssistantConversationForPhone(digits);
  const status = manual ? ASSISTANT_STATUS_MANUAL : ASSISTANT_STATUS_ACTIVE;
  if (existing) {
    const updated = await prisma.tatilAssistantConversation.update({
      where: { id: existing.id },
      data: {
        status,
        guestPhone: existing.guestPhone?.trim() || digits,
        ...(guestName?.trim()
          ? { guestName: guestName.trim() }
          : {}),
      },
    });
    return { ok: true as const, conversationId: updated.id, status: updated.status };
  }
  const created = await prisma.tatilAssistantConversation.create({
    data: {
      channel: "whatsapp",
      guestPhone: digits,
      guestName: guestName?.trim() || null,
      status,
      searchState: {},
    },
  });
  return { ok: true as const, conversationId: created.id, status: created.status };
}

export async function setAssistantManualByConversationId(
  conversationId: string,
  manual: boolean
) {
  const updated = await prisma.tatilAssistantConversation.update({
    where: { id: conversationId },
    data: { status: manual ? ASSISTANT_STATUS_MANUAL : ASSISTANT_STATUS_ACTIVE },
  });
  return updated;
}
