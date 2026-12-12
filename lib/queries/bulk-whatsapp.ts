import { BulkWhatsappMessageStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { planBulkWhatsappPendingTimes } from "@/lib/bulk-whatsapp";

const reportMessageSelect = {
  id: true,
  customerName: true,
  phone: true,
  tagLabels: true,
  renderedBody: true,
  status: true,
  errorMessage: true,
  sentAt: true,
  createdAt: true,
  campaign: {
    select: {
      id: true,
      title: true,
      scheduleEnabled: true,
    },
  },
} as const;

async function withPlannedSendTimes<
  T extends {
    id: string;
    createdAt: Date;
    status: BulkWhatsappMessageStatus;
    campaign: { id: string; scheduleEnabled: boolean };
  },
>(messages: T[]) {
  const campaignIds = [
    ...new Set(
      messages.filter((item) => item.campaign.scheduleEnabled).map((item) => item.campaign.id)
    ),
  ];
  if (campaignIds.length === 0) {
    return messages.map((item) => ({ ...item, plannedAt: null as string | null }));
  }

  const [campaigns, pending] = await Promise.all([
    prisma.bulkWhatsappCampaign.findMany({
      where: { id: { in: campaignIds }, scheduleEnabled: true },
      select: {
        id: true,
        scheduleEnabled: true,
        scheduleFirstDate: true,
        scheduleFirstTime: true,
        scheduleDays: true,
        scheduleStartTime: true,
        scheduleEndTime: true,
        intervalSeconds: true,
        lastProcessedAt: true,
      },
    }),
    prisma.bulkWhatsappOutboundMessage.findMany({
      where: {
        campaignId: { in: campaignIds },
        status: { in: [BulkWhatsappMessageStatus.PENDING, BulkWhatsappMessageStatus.SENDING] },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, campaignId: true },
    }),
  ]);

  const plannedById = new Map<string, string>();
  for (const campaign of campaigns) {
    const queue = pending.filter((item) => item.campaignId === campaign.id);
    const times = planBulkWhatsappPendingTimes(campaign, queue.length);
    queue.forEach((item, index) => {
      const time = times[index];
      if (time) plannedById.set(item.id, time.toISOString());
    });
  }

  return messages.map((item) => ({
    ...item,
    plannedAt:
      item.status === BulkWhatsappMessageStatus.PENDING ||
      item.status === BulkWhatsappMessageStatus.SENDING
        ? plannedById.get(item.id) ?? null
        : null,
  }));
}

export async function getBulkWhatsappPageData() {
  const [templates, tags, activeCampaign, reportMessages] = await Promise.all([
    prisma.bulkWhatsappTemplate.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.customerTag.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.bulkWhatsappCampaign.findFirst({
      where: {
        status: {
          in: ["DRAFT", "SCHEDULED", "RUNNING", "PAUSED"],
        },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        messageBody: true,
        salutation: true,
        appendTimestamp: true,
        useCustomerName: true,
        intervalSeconds: true,
        status: true,
        tagFilterIds: true,
        tagExcludeIds: true,
        scheduleEnabled: true,
        scheduleFirstDate: true,
        scheduleFirstTime: true,
        scheduleDays: true,
        scheduleStartTime: true,
        scheduleEndTime: true,
        totalCount: true,
        sentCount: true,
        failedCount: true,
        lastProcessedAt: true,
        createdAt: true,
      },
    }),
    prisma.bulkWhatsappOutboundMessage.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
      select: reportMessageSelect,
    }),
  ]);

  return {
    templates,
    tags,
    activeCampaign,
    reportMessages: await withPlannedSendTimes(reportMessages),
  };
}

export type BulkWhatsappPageData = Awaited<
  ReturnType<typeof getBulkWhatsappPageData>
>;

export async function getBulkWhatsappReportMessages(filters?: {
  status?: BulkWhatsappMessageStatus | "ALL";
  tag?: string;
  campaignId?: string;
}) {
  const messages = await prisma.bulkWhatsappOutboundMessage.findMany({
    where: {
      ...(filters?.campaignId ? { campaignId: filters.campaignId } : {}),
      ...(filters?.status && filters.status !== "ALL"
        ? { status: filters.status }
        : {}),
      ...(filters?.tag
        ? { tagLabels: { has: filters.tag } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: reportMessageSelect,
  });

  return withPlannedSendTimes(messages);
}
