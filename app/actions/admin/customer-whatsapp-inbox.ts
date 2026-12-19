"use server";

import { requireAdmin } from "@/lib/auth-helpers";
import { isBlacklistedContact } from "@/lib/customer-blacklist";
import {
  listCustomerWhatsappChats,
  listCustomerWhatsappMessages,
  sendCustomerWhatsappReply,
} from "@/lib/customer-whatsapp-inbox";
import { getCustomerInboxProfile } from "@/lib/customer-inbox-profile";
import type {
  CustomerWhatsappChatPage,
  CustomerWhatsappThread,
} from "@/lib/customer-whatsapp-types";
import {
  ASSISTANT_STATUS_MANUAL,
  findAssistantConversationForPhone,
  setAssistantManualForPhone,
} from "@/lib/tatil-assistant-manual";

export async function loadCustomerWhatsappChats(
  offset = 0
): Promise<CustomerWhatsappChatPage> {
  await requireAdmin();
  return listCustomerWhatsappChats(offset);
}

export async function loadCustomerWhatsappThread(
  chatId: string
): Promise<CustomerWhatsappThread> {
  await requireAdmin();
  try {
    const messages = await listCustomerWhatsappMessages(chatId);
    return { chatId, messages, error: null };
  } catch (error) {
    return {
      chatId,
      messages: [],
      error: error instanceof Error ? error.message : "Yazışma alınamadı",
    };
  }
}

export async function loadCustomerInboxProfile(input: {
  customerId?: string | null;
  phoneDigits?: string | null;
  name?: string | null;
}) {
  await requireAdmin();
  return getCustomerInboxProfile(input);
}

export async function replyCustomerWhatsapp(
  chatId: string,
  text: string,
  phoneDigits: string
): Promise<{ ok: true } | { error: string }> {
  await requireAdmin();
  try {
    if (phoneDigits && (await isBlacklistedContact({ phone: phoneDigits }))) {
      return { error: "Bu numara kara listede. Mesaj gönderilmedi." };
    }
    await sendCustomerWhatsappReply(chatId, text);
    // Personel yazınca YumYum bu sohbette susar.
    if (phoneDigits) {
      await setAssistantManualForPhone(phoneDigits, true);
    }
    return { ok: true };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Mesaj gönderilemedi",
    };
  }
}

export async function getYumyumManualState(phoneDigits: string) {
  await requireAdmin();
  const conversation = await findAssistantConversationForPhone(phoneDigits);
  return {
    manual: conversation?.status === ASSISTANT_STATUS_MANUAL,
    conversationId: conversation?.id ?? null,
  };
}

export async function setYumyumManualMode(
  phoneDigits: string,
  manual: boolean
): Promise<{ ok: true; manual: boolean } | { error: string }> {
  await requireAdmin();
  const result = await setAssistantManualForPhone(phoneDigits, manual);
  if (!result.ok) return { error: result.error };
  return { ok: true, manual };
}
