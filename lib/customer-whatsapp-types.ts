export const CUSTOMER_WHATSAPP_LINE_LABEL = "0252 618 01 08";
export const CUSTOMER_WHATSAPP_INBOX_PATH = "/admin/musteri-yonetimi/whatsapp";
export const CUSTOMER_WHATSAPP_MESSAGE_MAX = 4000;

export function customerWhatsappInboxUrl(phone: string) {
  const params = new URLSearchParams();
  const trimmed = phone.trim();
  if (trimmed) params.set("phone", trimmed);
  const query = params.toString();
  return query ? `${CUSTOMER_WHATSAPP_INBOX_PATH}?${query}` : CUSTOMER_WHATSAPP_INBOX_PATH;
}

export function normalizeCustomerWhatsappMessageBody(text: string) {
  return text.replace(/\u00a0/g, " ").trim();
}

export function validateCustomerWhatsappMessageBody(text: string) {
  const body = normalizeCustomerWhatsappMessageBody(text);
  if (!body) throw new Error("Mesaj boş olamaz");
  if (body.length > CUSTOMER_WHATSAPP_MESSAGE_MAX) {
    throw new Error("Mesaj 4000 karakterden uzun olamaz");
  }
  return body;
}

export type InboxChannel =
  | "whatsapp"
  | "messenger"
  | "instagram"
  | "facebook-comments"
  | "instagram-comments"
  | "facebook-lead";

export type CustomerWhatsappChat = {
  id: string;
  channel?: InboxChannel;
  title: string;
  phoneDigits: string;
  preview: string;
  fromMe: boolean;
  timestamp: number;
  unreadCount: number;
  customerId: string | null;
  customerName: string | null;
  permalink?: string;
};

export type CustomerWhatsappMessage = {
  id: string;
  text: string;
  fromMe: boolean;
  timestamp: number;
  media: boolean;
};

export type CustomerWhatsappChatPage = {
  chats: CustomerWhatsappChat[];
  hasMore: boolean;
  nextOffset: number;
  lineLabel: string;
  connectedName: string | null;
  error: string | null;
};

export type CustomerWhatsappThread = {
  chatId: string;
  messages: CustomerWhatsappMessage[];
  error: string | null;
};
