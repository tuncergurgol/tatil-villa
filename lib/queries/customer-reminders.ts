import { prisma } from "@/lib/db";

export type ReminderListFilter = {
  kind: "all" | "options" | "price";
  state: "open" | "closed" | "all";
};

export type CustomerReminderRow = {
  id: string;
  kind: string;
  status: string;
  stage: string;
  guestName: string;
  guestPhone: string;
  checkIn: string;
  checkOut: string;
  regionLabel: string;
  closedReason: string;
  note: string;
  sentCount: number;
  lastMessageAt: Date;
  nextRunAt: Date | null;
  lastSentAt: Date | null;
};

const OPEN = ["scheduled", "awaiting_reply"];

export function reminderKindLabel(kind: string) {
  return kind === "price" ? "Fiyat bekleniyor" : "Seçenek takibi";
}

export function reminderStateLabel(row: {
  kind: string;
  status: string;
  stage: string;
  closedReason: string;
}) {
  if (row.status !== "closed") {
    if (row.kind === "price" && row.stage.startsWith("season:")) {
      const year = row.stage.slice("season:".length);
      return `${year} fiyatı girilince rezervasyon sorulacak`;
    }
    if (row.kind === "price") return "Fiyat veya müsaitlik bekleniyor";
    if (row.status === "awaiting_reply") return "Hatırlatma gönderildi";
    if (row.stage === "week") return "Bir hafta sonra sorulacak";
    return "2 gün sonra, saat 11:00";
  }
  switch (row.closedReason) {
    case "declined":
      return "Vazgeçti, takip bitti";
    case "answered":
      return "Yazışma sürdü";
    case "stay_started":
      return "Konaklama tarihi geldi";
    case "blacklist":
      return "Kara liste";
    case "price_notified":
      return "Fiyat bildirildi";
    case "offered":
      return "Seçenek sunuldu";
    case "price_wait":
      return "Fiyat beklemeye alındı";
    case "manual":
      return "Elle kapatıldı";
    case "prepayment_shared":
      return "Ödeme bilgisi gönderildi";
    default:
      return "Kapandı";
  }
}

export async function listCustomerReminders(filter: ReminderListFilter) {
  const rows = await prisma.customerReminder.findMany({
    where: {
      ...(filter.kind === "all" ? {} : { kind: filter.kind }),
      ...(filter.state === "open"
        ? { status: { in: OPEN } }
        : filter.state === "closed"
          ? { status: "closed" }
          : {}),
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 300,
    select: {
      id: true,
      kind: true,
      status: true,
      stage: true,
      guestName: true,
      guestPhone: true,
      checkIn: true,
      checkOut: true,
      regionLabel: true,
      closedReason: true,
      note: true,
      sentCount: true,
      lastMessageAt: true,
      nextRunAt: true,
      lastSentAt: true,
    },
  });

  const [optionsOpen, priceOpen, closed] = await Promise.all([
    prisma.customerReminder.count({
      where: { kind: "options", status: { in: OPEN } },
    }),
    prisma.customerReminder.count({
      where: { kind: "price", status: "scheduled" },
    }),
    prisma.customerReminder.count({ where: { status: "closed" } }),
  ]);

  return {
    rows: rows satisfies CustomerReminderRow[],
    counts: { optionsOpen, priceOpen, closed },
  };
}
