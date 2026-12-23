import { findCustomerByPhone, registerInboxPeople } from "@/lib/customer-crm";
import { isBlacklistedContact } from "@/lib/customer-blacklist";
import { prisma } from "@/lib/db";
import { resolveAssistantInboundPhone } from "@/lib/tatil-assistant-whatsapp";
import {
  formatTurkishPhoneDisplay,
  normalizeStoredTurkishPhone,
  normalizeTurkishPhoneDigits,
} from "@/lib/phone-utils";
import { getCompanySettings } from "@/lib/queries/company-settings";
import { getNotificationWahaConfig } from "@/lib/queries/tatil-assistant";
import { setAssistantManualForPhone } from "@/lib/tatil-assistant-manual";
import {
  getWahaConnectionState,
  isWahaLidResolutionError,
  normalizePhoneNumberForWaha,
  resolveWahaOutboundChatId,
  sendWahaTextMessage,
  serializeWahaChatId,
  wahaRequest,
  type WahaChatId,
  type WahaChatMessage,
} from "@/lib/waha-client";
import {
  CUSTOMER_WHATSAPP_LINE_LABEL,
  validateCustomerWhatsappMessageBody,
  type CustomerWhatsappChat,
  type CustomerWhatsappChatPage,
  type CustomerWhatsappMessage,
} from "@/lib/customer-whatsapp-types";

const CUSTOMER_LINE_SUFFIX = "2526180108";
const PAGE_SIZE = 40;
const THREAD_LIMIT = 80;

type OverviewChat = {
  id?: WahaChatId;
  name?: string | null;
  lastMessage?: WahaChatMessage | null;
  timestamp?: number;
  unreadCount?: number;
  isGroup?: boolean;
  _chat?: {
    isGroup?: boolean;
    unreadCount?: number;
    timestamp?: number;
    name?: string | null;
  } | null;
};

function unixSeconds(value: unknown) {
  const raw = Number(value ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw > 1_000_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
}

function messageText(message: WahaChatMessage | null | undefined) {
  if (!message) return "";
  const caption =
    typeof message._data?.caption === "string" ? message._data.caption : "";
  const nestedBody =
    typeof message._data?.body === "string" ? message._data.body : "";
  return (message.body || message.text || caption || nestedBody || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function messageId(message: WahaChatMessage, index: number) {
  const id = message.id;
  if (typeof id === "string" && id.trim()) return id.trim();
  if (id && typeof id === "object" && "_serialized" in id) {
    const serialized = (id as { _serialized?: string })._serialized?.trim();
    if (serialized) return serialized;
  }
  return `${message.timestamp ?? "t"}:${index}:${(message.body ?? "").slice(0, 24)}`;
}

export function assertDirectCustomerChatId(chatId: string) {
  const id = chatId.trim();
  if (!id || id.length > 160) {
    throw new Error("Geçersiz sohbet");
  }
  if (/@(g\.us|broadcast)\b|status@/i.test(id)) {
    throw new Error("Grup ve durum sohbetleri bu sayfada yok");
  }
  if (!/^[\w.-]+@(c\.us|lid|s\.whatsapp\.net)$/.test(id)) {
    throw new Error("Geçersiz sohbet");
  }
  return id;
}

function isDirectChat(chat: OverviewChat, chatId: string) {
  if (!chatId) return false;
  if (chat.isGroup || chat._chat?.isGroup) return false;
  if (chatId.includes("@g.us") || chatId.includes("status@")) return false;
  if (chatId.includes("@broadcast")) return false;
  return true;
}

function phoneDigitsFromChatId(chatId: string) {
  if (!/@(c\.us|s\.whatsapp\.net)$/i.test(chatId)) return "";
  return phoneDigitsFromName(chatId.split("@")[0] ?? "");
}

function phoneDigitsFromName(name: string) {
  const digits = name.replace(/\D/g, "");
  if (digits.startsWith("90") && digits.length >= 12) {
    return normalizeTurkishPhoneDigits(digits);
  }
  if (digits.startsWith("0") && digits.length === 11) {
    return normalizeTurkishPhoneDigits(digits);
  }
  if (digits.length === 10 && digits.startsWith("5")) return digits;
  return "";
}

async function customerWahaConfig() {
  const settings = await getCompanySettings();
  const config = getNotificationWahaConfig(settings);
  if (!config.baseUrl || !config.apiKey || !config.sessionName) {
    throw new Error("Müşteri WhatsApp oturumu yapılandırılmamış");
  }

  const state = await getWahaConnectionState(
    config.baseUrl,
    config.apiKey,
    config.sessionName
  );
  const phoneDigits = (state?.phoneId ?? "").replace(/\D/g, "");
  if (!phoneDigits.endsWith(CUSTOMER_LINE_SUFFIX)) {
    throw new Error(
      `Bağlı oturum ${CUSTOMER_WHATSAPP_LINE_LABEL} müşteri hattı değil`
    );
  }
  if (state?.status !== "WORKING") {
    throw new Error("Müşteri WhatsApp hattı bağlı değil");
  }

  return { ...config, pushName: state.pushName };
}

function toChat(chat: OverviewChat): CustomerWhatsappChat | null {
  const id = serializeWahaChatId(chat.id);
  if (!isDirectChat(chat, id)) return null;

  const rawName = (chat.name || chat._chat?.name || "").trim();
  const phoneDigits =
    phoneDigitsFromName(rawName) || phoneDigitsFromChatId(id);
  const text = messageText(chat.lastMessage);
  const media = chat.lastMessage?.hasMedia === true;
  const preview = (text || (media ? "Medya" : "")).slice(0, 180);

  return {
    id,
    title: rawName || "İsimsiz sohbet",
    phoneDigits,
    preview,
    fromMe: chat.lastMessage?.fromMe === true,
    timestamp: unixSeconds(
      chat.timestamp || chat._chat?.timestamp || chat.lastMessage?.timestamp
    ),
    unreadCount: Number(chat.unreadCount ?? chat._chat?.unreadCount ?? 0) || 0,
    customerId: null,
    customerName: null,
  };
}

const resolvedLidPhones = new Map<string, string>();

async function withResolvedPhones(chats: CustomerWhatsappChat[]) {
  const resolved: CustomerWhatsappChat[] = [];
  for (const chat of chats) {
    if (chat.phoneDigits.length === 10 || !chat.id.includes("@lid")) {
      resolved.push(chat);
      continue;
    }
    const cached = resolvedLidPhones.get(chat.id);
    if (cached !== undefined) {
      resolved.push({ ...chat, phoneDigits: cached });
      continue;
    }
    const raw = await resolveAssistantInboundPhone(chat.id, "");
    const digits = normalizeTurkishPhoneDigits(raw);
    const phone = digits.length === 10 && digits.startsWith("5") ? digits : "";
    resolvedLidPhones.set(chat.id, phone);
    resolved.push({ ...chat, phoneDigits: phone || chat.phoneDigits });
  }
  return resolved;
}

async function attachCustomers(chats: CustomerWhatsappChat[]) {
  const digits = [
    ...new Set(chats.map((chat) => chat.phoneDigits).filter((value) => value.length === 10)),
  ];
  if (!digits.length) return chats;

  const customers = await prisma.customer.findMany({
    where: {
      OR: digits.map((value) => ({ phone: { endsWith: value } })),
    },
    select: { id: true, fullName: true, phone: true },
    take: 200,
  });

  const byDigits = new Map<string, { id: string; fullName: string }>();
  for (const customer of customers) {
    const key = normalizeTurkishPhoneDigits(customer.phone);
    if (key.length === 10 && !byDigits.has(key)) {
      byDigits.set(key, { id: customer.id, fullName: customer.fullName });
    }
  }

  return chats.map((chat) => {
    const match = chat.phoneDigits ? byDigits.get(chat.phoneDigits) : undefined;
    if (!match) return chat;
    return {
      ...chat,
      customerId: match.id,
      customerName: match.fullName,
    };
  });
}

export async function countCustomerWhatsappUnread(): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const config = await customerWahaConfig();
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: "0",
    });
    const data = await wahaRequest<OverviewChat[] | { chats?: OverviewChat[] }>(
      config.baseUrl,
      config.apiKey,
      `/api/${encodeURIComponent(config.sessionName)}/chats/overview?${params.toString()}`,
      { signal: controller.signal }
    );
    const raw = Array.isArray(data) ? data : data?.chats ?? [];
    return raw.reduce((sum, chat) => {
      const id = serializeWahaChatId(chat.id);
      if (!isDirectChat(chat, id)) return sum;
      const unread = Number(chat.unreadCount ?? chat._chat?.unreadCount ?? 0);
      if (!Number.isFinite(unread) || unread <= 0) return sum;
      return sum + unread;
    }, 0);
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

export async function listCustomerWhatsappChats(
  offset = 0
): Promise<CustomerWhatsappChatPage> {
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
  try {
    const config = await customerWahaConfig();
    const params = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String(safeOffset),
    });
    const data = await wahaRequest<OverviewChat[] | { chats?: OverviewChat[] }>(
      config.baseUrl,
      config.apiKey,
      `/api/${encodeURIComponent(config.sessionName)}/chats/overview?${params.toString()}`
    );
    const raw = Array.isArray(data) ? data : data?.chats ?? [];
    const mapped = await withResolvedPhones(
      raw
        .map(toChat)
        .filter((chat): chat is CustomerWhatsappChat => Boolean(chat))
        .sort((left, right) => right.timestamp - left.timestamp)
    );
    for (const chat of mapped) {
      await registerInboxPeople({
        channel: "whatsapp",
        title: chat.title,
        phone: chat.phoneDigits,
        firstContactAt:
          chat.timestamp > 0 ? new Date(chat.timestamp * 1000) : new Date(),
      });
    }
    const chats = await attachCustomers(mapped);

    return {
      chats,
      hasMore: raw.length === PAGE_SIZE,
      nextOffset: safeOffset + raw.length,
      lineLabel: CUSTOMER_WHATSAPP_LINE_LABEL,
      connectedName: config.pushName,
      error: null,
    };
  } catch (error) {
    return {
      chats: [],
      hasMore: false,
      nextOffset: safeOffset,
      lineLabel: CUSTOMER_WHATSAPP_LINE_LABEL,
      connectedName: null,
      error: error instanceof Error ? error.message : "Sohbetler alınamadı",
    };
  }
}

export async function listCustomerWhatsappMessages(
  chatId: string
): Promise<CustomerWhatsappMessage[]> {
  const id = assertDirectCustomerChatId(chatId);
  const config = await customerWahaConfig();
  const params = new URLSearchParams({
    limit: String(THREAD_LIMIT),
    downloadMedia: "false",
  });
  const data = await wahaRequest<WahaChatMessage[] | { messages?: WahaChatMessage[] }>(
    config.baseUrl,
    config.apiKey,
    `/api/${encodeURIComponent(config.sessionName)}/chats/${encodeURIComponent(id)}/messages?${params.toString()}`
  );
  const raw = Array.isArray(data) ? data : data?.messages ?? [];

  return raw
    .map((message, index): CustomerWhatsappMessage | null => {
      const text = messageText(message).slice(0, 4000);
      const media = message.hasMedia === true;
      if (!text && !media) return null;
      return {
        id: messageId(message, index),
        text: text || "Medya",
        fromMe: message.fromMe === true,
        timestamp: unixSeconds(message.timestamp),
        media,
      };
    })
    .filter((message): message is CustomerWhatsappMessage => Boolean(message))
    .sort((left, right) => left.timestamp - right.timestamp || left.id.localeCompare(right.id));
}

export async function sendCustomerWhatsappReply(chatId: string, text: string) {
  const id = assertDirectCustomerChatId(chatId);
  const body = validateCustomerWhatsappMessageBody(text);

  const config = await customerWahaConfig();
  await sendWahaTextMessage(
    config.baseUrl,
    config.apiKey,
    config.sessionName,
    id,
    body
  );
}

export async function startCustomerWhatsappByPhone(
  phoneRaw: string,
  text?: string
): Promise<{
  chat: CustomerWhatsappChat;
  messages: CustomerWhatsappMessage[];
}> {
  const stored = normalizeStoredTurkishPhone(phoneRaw);
  const wahaDigits = normalizePhoneNumberForWaha(stored || phoneRaw);
  if (!wahaDigits || wahaDigits.length < 10) {
    throw new Error("Geçerli bir telefon numarası yazın");
  }

  if (await isBlacklistedContact({ phone: stored || phoneRaw })) {
    throw new Error("Bu numara kara listede. Mesaj başlatılamadı.");
  }

  const body = text?.trim()
    ? validateCustomerWhatsappMessageBody(text)
    : "";

  const config = await customerWahaConfig();
  const phoneDigits = normalizeTurkishPhoneDigits(stored || phoneRaw);
  const resolved = await resolveWahaOutboundChatId(
    config.baseUrl,
    config.apiKey,
    config.sessionName,
    wahaDigits
  );
  if (!resolved.ok) {
    throw new Error(resolved.error);
  }

  let chatId = assertDirectCustomerChatId(resolved.chatId);

  if (body) {
    try {
      await sendWahaTextMessage(
        config.baseUrl,
        config.apiKey,
        config.sessionName,
        chatId,
        body
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isWahaLidResolutionError(message)) throw error;
      const retry = await resolveWahaOutboundChatId(
        config.baseUrl,
        config.apiKey,
        config.sessionName,
        wahaDigits
      );
      if (!retry.ok) throw new Error(retry.error);
      chatId = assertDirectCustomerChatId(retry.chatId);
      await sendWahaTextMessage(
        config.baseUrl,
        config.apiKey,
        config.sessionName,
        chatId,
        body
      );
    }
    if (phoneDigits.length >= 10) {
      await setAssistantManualForPhone(phoneDigits, true);
    }
  }
  let messages: CustomerWhatsappMessage[] = [];
  try {
    messages = await listCustomerWhatsappMessages(chatId);
  } catch {
    messages = [];
  }

  if (
    body &&
    !messages.some((message) => message.fromMe && message.text === body)
  ) {
    messages = [
      ...messages,
      {
        id: `local:${Date.now()}`,
        text: body,
        fromMe: true,
        timestamp: Math.floor(Date.now() / 1000),
        media: false,
      },
    ];
  }

  const customer =
    phoneDigits.length >= 10 ? await findCustomerByPhone(phoneDigits) : null;
  const last = messages[messages.length - 1];
  const title =
    customer?.fullName ||
    (phoneDigits.length === 10
      ? formatTurkishPhoneDisplay(phoneDigits)
      : stored || wahaDigits);

  const chat: CustomerWhatsappChat = {
    id: chatId,
    channel: "whatsapp",
    title,
    phoneDigits,
    preview: last?.text ?? "",
    fromMe: last?.fromMe ?? false,
    timestamp: last?.timestamp || Math.floor(Date.now() / 1000),
    unreadCount: 0,
    customerId: customer?.id ?? null,
    customerName: customer?.fullName ?? null,
  };

  await registerInboxPeople({
    channel: "whatsapp",
    title: chat.title,
    phone: chat.phoneDigits || stored,
    firstContactAt: new Date(),
  });

  return { chat, messages };
}
