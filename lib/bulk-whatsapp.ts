/** Yeni kampanyalarda varsayılan: gerçekten 60 sn’de bir mesaj */
export const DEFAULT_BULK_WHATSAPP_INTERVAL_SECONDS = 60;

export const BULK_WHATSAPP_WEEKDAYS = [
  { id: "MON", label: "Pazartesi" },
  { id: "TUE", label: "Salı" },
  { id: "WED", label: "Çarşamba" },
  { id: "THU", label: "Perşembe" },
  { id: "FRI", label: "Cuma" },
  { id: "SAT", label: "Cumartesi" },
  { id: "SUN", label: "Pazar" },
] as const;

export type BulkWhatsappWeekdayId =
  (typeof BULK_WHATSAPP_WEEKDAYS)[number]["id"];

const WEEKDAY_BY_JS_DAY: BulkWhatsappWeekdayId[] = [
  "SUN",
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
];

export function parseHmToMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return 0;
  const hours = Number.parseInt(match[1]!, 10);
  const minutes = Number.parseInt(match[2]!, 10);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return 0;
  return hours * 60 + minutes;
}

export function formatBulkWhatsappPlanTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} - ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatBulkWhatsappTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} - ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function messageCustomerName(raw: string, useCustomerName: boolean): string {
  if (!useCustomerName) return "";
  const name = raw.trim();
  if (!name) return "";
  const folded = name.toLocaleLowerCase("tr-TR");
  if (
    folded === "misafir" ||
    folded === "misafir adı" ||
    folded === "değerli misafirimiz"
  ) {
    return "";
  }
  const digits = name.replace(/\D/g, "");
  const letters = name.replace(/[\d\s+\-().]/g, "");
  if (digits.length >= 8 && letters.length < 2) return "";
  if (letters.length < 2) return "";
  return name;
}

/** Ad varsa "Merhaba Ad Soyad,". Ad yoksa "Merhaba,". */
export function formatBulkGreetingLine(word: string, name: string) {
  const clean = name.trim().replace(/[,.\s]+$/g, "");
  return clean ? `${word} ${clean},` : `${word},`;
}

function rewriteGreetingLine(text: string, word: string, name: string) {
  const lines = text.split("\n");
  const first = lines[0] ?? "";
  const lead = /^\s*/.exec(first)?.[0] ?? "";
  const trimmed = first.trim();
  const found = new RegExp(`^${word}\\b[\\s,]*([\\s\\S]*)$`, "i").exec(trimmed);
  if (!found) return text;
  const rest = (found[1] ?? "").trim().replace(/,+\s*$/g, "");
  const cleanName = name.trim();
  const restIsName = Boolean(
    cleanName &&
      rest.toLocaleLowerCase("tr-TR") === cleanName.toLocaleLowerCase("tr-TR")
  );
  if (rest && !restIsName) return text;
  lines[0] = `${lead}${formatBulkGreetingLine(word, restIsName ? cleanName : "")}`;
  return lines.join("\n");
}

export function renderBulkWhatsappMessage(input: {
  body: string;
  customerName: string;
  salutation: "NONE" | "SAYIN" | "MERHABA";
  appendTimestamp: boolean;
  useCustomerName?: boolean;
  now?: Date;
}): string {
  const useCustomerName = input.useCustomerName === true;
  const customerName = messageCustomerName(input.customerName, useCustomerName);
  const nameToken = /##MÜŞTERİADI-SOYADI##|\(\s*Misafir Adı\s*\)/gi;
  const hasNameToken = nameToken.test(input.body);
  nameToken.lastIndex = 0;
  let text = input.body;
  if (useCustomerName) {
    text = text.replace(nameToken, customerName).replace(/[ \t]{2,}/g, " ").replace(/\s+,/g, ",");
  }

  if (input.salutation === "SAYIN" || input.salutation === "MERHABA") {
    const word = input.salutation === "SAYIN" ? "Sayın" : "Merhaba";
    const bodyAlreadyGreets = new RegExp(`^\\s*${word}\\b`, "i").test(text);
    if (!bodyAlreadyGreets) {
      const greeting =
        customerName && !hasNameToken
          ? formatBulkGreetingLine(word, customerName)
          : `${word},`;
      text = `${greeting}\n\n${text}`;
    } else {
      text = rewriteGreetingLine(text, word, customerName);
    }
  } else if (customerName && !hasNameToken) {
    text = `${customerName}\n\n${text}`;
  }

  if (input.appendTimestamp) {
    const now = input.now ?? new Date();
    text = `${text}\n\n${formatBulkWhatsappTimestamp(now)}`;
  }

  return text.trim();
}

function isSameLocalDate(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isBulkWhatsappScheduleWindowOpen(
  campaign: {
    scheduleEnabled: boolean;
    scheduleFirstDate: Date | null;
    scheduleFirstTime: string;
    scheduleDays: string[];
    scheduleStartTime: string;
    scheduleEndTime: string;
  },
  now = new Date()
): boolean {
  if (!campaign.scheduleEnabled) return true;

  if (campaign.scheduleFirstDate) {
    const firstDate = new Date(campaign.scheduleFirstDate);
    firstDate.setHours(0, 0, 0, 0);
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    if (today < firstDate) return false;
  }

  const weekday = WEEKDAY_BY_JS_DAY[now.getDay()]!;
  if (
    campaign.scheduleDays.length > 0 &&
    !campaign.scheduleDays.includes(weekday)
  ) {
    return false;
  }

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = parseHmToMinutes(campaign.scheduleStartTime);
  const endMinutes = parseHmToMinutes(campaign.scheduleEndTime);
  if (currentMinutes < startMinutes || currentMinutes > endMinutes) {
    return false;
  }

  if (
    campaign.scheduleFirstDate &&
    isSameLocalDate(now, new Date(campaign.scheduleFirstDate))
  ) {
    const firstMinutes = parseHmToMinutes(campaign.scheduleFirstTime);
    if (currentMinutes < firstMinutes) return false;
  }

  return true;
}

type PlannedCampaign = {
  scheduleEnabled: boolean;
  scheduleFirstDate: Date | null;
  scheduleFirstTime: string;
  scheduleDays: string[];
  scheduleStartTime: string;
  scheduleEndTime: string;
  intervalSeconds: number;
  lastProcessedAt?: Date | null;
};

function startOfLocalDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function atLocalMinutes(day: Date, minutes: number): Date {
  const next = startOfLocalDay(day);
  next.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return next;
}

function windowOpenMinutes(campaign: PlannedCampaign, day: Date): number {
  const start = parseHmToMinutes(campaign.scheduleStartTime);
  if (
    campaign.scheduleFirstDate &&
    isSameLocalDate(day, new Date(campaign.scheduleFirstDate))
  ) {
    return Math.max(start, parseHmToMinutes(campaign.scheduleFirstTime));
  }
  return start;
}

/** Plan penceresinin içindeki ilk uygun an. */
export function snapToBulkWhatsappWindow(campaign: PlannedCampaign, from: Date): Date {
  let cursor = new Date(from.getTime());
  for (let step = 0; step < 500; step += 1) {
    if (campaign.scheduleFirstDate) {
      const firstDay = startOfLocalDay(new Date(campaign.scheduleFirstDate));
      if (startOfLocalDay(cursor) < firstDay) {
        cursor = atLocalMinutes(firstDay, windowOpenMinutes(campaign, firstDay));
        continue;
      }
    }

    const weekday = WEEKDAY_BY_JS_DAY[cursor.getDay()]!;
    if (campaign.scheduleDays.length > 0 && !campaign.scheduleDays.includes(weekday)) {
      const nextDay = addLocalDays(startOfLocalDay(cursor), 1);
      cursor = atLocalMinutes(nextDay, windowOpenMinutes(campaign, nextDay));
      continue;
    }

    const open = windowOpenMinutes(campaign, cursor);
    const end = parseHmToMinutes(campaign.scheduleEndTime);
    const minutes = cursor.getHours() * 60 + cursor.getMinutes();
    if (minutes < open) return atLocalMinutes(cursor, open);
    if (minutes <= end) {
      const snapped = new Date(cursor);
      snapped.setSeconds(0, 0);
      return snapped;
    }

    const nextDay = addLocalDays(startOfLocalDay(cursor), 1);
    cursor = atLocalMinutes(nextDay, windowOpenMinutes(campaign, nextDay));
  }

  return cursor;
}

export function planBulkWhatsappPendingTimes(
  campaign: PlannedCampaign,
  pendingCount: number,
  now = new Date()
): Date[] {
  if (!campaign.scheduleEnabled || pendingCount <= 0) return [];

  let cursor: Date;
  if (campaign.lastProcessedAt) {
    const afterLast = new Date(
      campaign.lastProcessedAt.getTime() + Math.max(1, campaign.intervalSeconds) * 1000
    );
    cursor = afterLast > now ? afterLast : now;
  } else if (campaign.scheduleFirstDate) {
    const firstDay = startOfLocalDay(new Date(campaign.scheduleFirstDate));
    cursor = atLocalMinutes(firstDay, windowOpenMinutes(campaign, firstDay));
  } else {
    cursor = now;
  }

  const times: Date[] = [];
  for (let index = 0; index < pendingCount; index += 1) {
    const slot = snapToBulkWhatsappWindow(campaign, cursor);
    times.push(slot);
    cursor = new Date(slot.getTime() + Math.max(1, campaign.intervalSeconds) * 1000);
  }
  return times;
}

export const BULK_WHATSAPP_MESSAGE_STATUS_LABELS = {
  PENDING: "Beklemede",
  SENDING: "Gönderiliyor",
  SENT: "Gönderildi",
  FAILED: "Hatalı",
  CANCELLED: "İptal",
} as const;

export const BULK_WHATSAPP_CAMPAIGN_STATUS_LABELS = {
  DRAFT: "Taslak",
  SCHEDULED: "Planlandı",
  RUNNING: "Gönderiliyor",
  PAUSED: "Duraklatıldı",
  STOPPED: "Durduruldu",
  COMPLETED: "Tamamlandı",
} as const;
