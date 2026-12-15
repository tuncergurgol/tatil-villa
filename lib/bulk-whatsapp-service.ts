import {
  BulkWhatsappCampaignStatus,
  BulkWhatsappMessageStatus,
  BulkWhatsappSalutation,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  isBulkWhatsappScheduleWindowOpen,
  messageCustomerName,
  renderBulkWhatsappMessage,
} from "@/lib/bulk-whatsapp";
import { sendCustomerNotificationWhatsApp } from "@/lib/whatsapp-delivery";
import { normalizeTurkishPhoneDigits } from "@/lib/phone-utils";
import { isBlacklistedContact } from "@/lib/customer-blacklist";
import { BLACKLIST_TAG_NAMES } from "@/lib/customer-crm-channels";
import { findCustomerByPhone } from "@/lib/customer-crm";

type CampaignConfig = {
  title: string;
  messageBody: string;
  templateId?: string | null;
  salutation: BulkWhatsappSalutation;
  appendTimestamp: boolean;
  useCustomerName: boolean;
  intervalSeconds: number;
  tagFilterIds: string[];
  tagExcludeIds: string[];
  scheduleEnabled: boolean;
  scheduleFirstDate?: Date | null;
  scheduleFirstTime: string;
  scheduleDays: string[];
  scheduleStartTime: string;
  scheduleEndTime: string;
};

export async function getBulkWhatsappRecipients(
  tagFilterIds: string[],
  tagExcludeIds: string[] = []
) {
  const includeIds = tagFilterIds.filter((id) => !tagExcludeIds.includes(id));
  const excludeIds = tagExcludeIds.filter(Boolean);
  const customers = await prisma.customer.findMany({
    where: {
      active: true,
      blacklisted: false,
      phone: { not: "" },
      ...(includeIds.length > 0
        ? {
            tags: {
              some: {
                tagId: { in: includeIds },
              },
            },
          }
        : {}),
      AND: [
        {
          NOT: {
            tags: {
              some: {
                tag: { name: { in: [...BLACKLIST_TAG_NAMES] } },
              },
            },
          },
        },
        ...(excludeIds.length > 0
          ? [
              {
                NOT: {
                  tags: {
                    some: {
                      tagId: { in: excludeIds },
                    },
                  },
                },
              },
            ]
          : []),
      ],
    },
    select: {
      id: true,
      fullName: true,
      phone: true,
      tags: {
        select: {
          tag: {
            select: { name: true },
          },
        },
      },
    },
    orderBy: [{ fullName: "asc" }, { createdAt: "asc" }],
  });

  const byPhone = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      phone: string;
      tagLabels: string[];
    }
  >();

  for (const customer of customers) {
    const digits = normalizeTurkishPhoneDigits(customer.phone);
    if (digits.length < 10) continue;
    const key = digits.slice(-10);
    const next = {
      customerId: customer.id,
      customerName: customer.fullName,
      phone: customer.phone,
      tagLabels: customer.tags.map((entry) => entry.tag.name),
    };
    const previous = byPhone.get(key);
    const previousHasName = previous
      ? Boolean(messageCustomerName(previous.customerName, true))
      : false;
    const nextHasName = Boolean(messageCustomerName(next.customerName, true));
    if (!previous || (!previousHasName && nextHasName)) {
      byPhone.set(key, next);
    }
  }

  return [...byPhone.values()].sort((a, b) => {
    const aNamed = messageCustomerName(a.customerName, true) ? 0 : 1;
    const bNamed = messageCustomerName(b.customerName, true) ? 0 : 1;
    if (aNamed !== bNamed) return aNamed - bNamed;
    return a.customerName.localeCompare(b.customerName, "tr");
  });
}

async function bookingGuestName(phone: string) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (digits.length < 10) return "";
  const tail = digits.slice(-10);
  const rows = await prisma.$queryRaw<Array<{ guestName: string }>>`
    SELECT "guestName"
    FROM "Booking"
    WHERE right(regexp_replace("guestPhone", '\\D', '', 'g'), 10) = ${tail}
    ORDER BY "checkIn" DESC
    LIMIT 5
  `;
  for (const row of rows) {
    const name = messageCustomerName(row.guestName, true);
    if (name) return name;
  }
  return "";
}

/** Kayıttaki gerçek ad. "Misafir" yer tutucusu hitaba yazılmaz. */
export async function resolveBulkGreetingName(phone: string, storedName = "") {
  const stored = messageCustomerName(storedName, true);
  if (stored) return stored;

  const customer = await findCustomerByPhone(phone);
  const fromCustomer = messageCustomerName(customer?.fullName ?? "", true);
  if (fromCustomer) return fromCustomer;

  if (customer) {
    const member = await prisma.memberAccount.findUnique({
      where: { customerId: customer.id },
      select: { fullName: true },
    });
    const fromMember = messageCustomerName(member?.fullName ?? "", true);
    if (fromMember) return fromMember;
  }

  return bookingGuestName(phone);
}

export async function createBulkWhatsappCampaign(
  config: CampaignConfig & { createdBy: string }
) {
  const recipients = await getBulkWhatsappRecipients(
    config.tagFilterIds,
    config.tagExcludeIds
  );
  if (recipients.length === 0) {
    throw new Error("Seçilen filtreye uygun telefonlu müşteri bulunamadı");
  }

  const initialStatus: BulkWhatsappCampaignStatus = config.scheduleEnabled
    ? BulkWhatsappCampaignStatus.SCHEDULED
    : BulkWhatsappCampaignStatus.DRAFT;

  const campaign = await prisma.bulkWhatsappCampaign.create({
    data: {
      title: config.title.trim() || "Toplu WhatsApp",
      messageBody: config.messageBody,
      templateId: config.templateId || null,
      salutation: config.salutation,
      appendTimestamp: config.appendTimestamp,
      useCustomerName: config.useCustomerName,
      intervalSeconds: Math.max(1, config.intervalSeconds),
      tagFilterIds: config.tagFilterIds,
      tagExcludeIds: config.tagExcludeIds,
      scheduleEnabled: config.scheduleEnabled,
      scheduleFirstDate: config.scheduleFirstDate ?? null,
      scheduleFirstTime: config.scheduleFirstTime,
      scheduleDays: config.scheduleDays,
      scheduleStartTime: config.scheduleStartTime,
      scheduleEndTime: config.scheduleEndTime,
      status: initialStatus,
      totalCount: recipients.length,
      createdBy: config.createdBy,
      messages: {
        create: recipients.map((recipient, index) => ({
          customerId: recipient.customerId,
          customerName: recipient.customerName,
          phone: recipient.phone,
          tagLabels: recipient.tagLabels,
          renderedBody: renderBulkWhatsappMessage({
            body: config.messageBody,
            customerName: recipient.customerName,
            salutation: config.salutation,
            appendTimestamp: config.appendTimestamp,
            useCustomerName: config.useCustomerName,
          }),
          status: BulkWhatsappMessageStatus.PENDING,
          createdAt: new Date(Date.now() + index),
        })),
      },
    },
  });

  return campaign;
}

async function finalizeCampaignIfDone(campaignId: string) {
  const pending = await prisma.bulkWhatsappOutboundMessage.count({
    where: {
      campaignId,
      status: {
        in: [
          BulkWhatsappMessageStatus.PENDING,
          BulkWhatsappMessageStatus.SENDING,
        ],
      },
    },
  });

  if (pending === 0) {
    await prisma.bulkWhatsappCampaign.update({
      where: { id: campaignId },
      data: {
        status: BulkWhatsappCampaignStatus.COMPLETED,
        completedAt: new Date(),
      },
    });
    return true;
  }

  return false;
}

export async function processBulkWhatsappCampaignNext(campaignId: string) {
  const campaign = await prisma.bulkWhatsappCampaign.findUnique({
    where: { id: campaignId },
  });

  if (!campaign) {
    return { ok: false as const, error: "Kampanya bulunamadı" };
  }

  if (campaign.status !== BulkWhatsappCampaignStatus.RUNNING) {
    return {
      ok: false as const,
      error: "Kampanya şu an gönderim modunda değil",
      status: campaign.status,
    };
  }

  if (!isBulkWhatsappScheduleWindowOpen(campaign)) {
    return {
      ok: true as const,
      waitingSchedule: true,
      status: campaign.status,
      sentCount: campaign.sentCount,
      failedCount: campaign.failedCount,
      totalCount: campaign.totalCount,
      waitMs: Math.max(1, campaign.intervalSeconds) * 1000,
    };
  }

  const intervalMs = Math.max(1, campaign.intervalSeconds) * 1000;
  if (campaign.lastProcessedAt) {
    const elapsed = Date.now() - campaign.lastProcessedAt.getTime();
    if (elapsed < intervalMs) {
      return {
        ok: true as const,
        waitingInterval: true,
        done: false,
        status: campaign.status,
        sentCount: campaign.sentCount,
        failedCount: campaign.failedCount,
        totalCount: campaign.totalCount,
        waitMs: Math.max(250, intervalMs - elapsed),
      };
    }
  }

  const nextMessage = await prisma.bulkWhatsappOutboundMessage.findFirst({
    where: {
      campaignId,
      status: BulkWhatsappMessageStatus.PENDING,
    },
    orderBy: { createdAt: "asc" },
  });

  if (!nextMessage) {
    const done = await finalizeCampaignIfDone(campaignId);
    return {
      ok: true as const,
      done,
      status: done
        ? BulkWhatsappCampaignStatus.COMPLETED
        : campaign.status,
      sentCount: campaign.sentCount,
      failedCount: campaign.failedCount,
      totalCount: campaign.totalCount,
    };
  }

  const claimed = await prisma.bulkWhatsappOutboundMessage.updateMany({
    where: { id: nextMessage.id, status: BulkWhatsappMessageStatus.PENDING },
    data: { status: BulkWhatsappMessageStatus.SENDING },
  });
  if (claimed.count !== 1) {
    return {
      ok: true as const,
      skipped: "claimed" as const,
      done: false,
      status: campaign.status,
      sentCount: campaign.sentCount,
      failedCount: campaign.failedCount,
      totalCount: campaign.totalCount,
      waitMs: campaign.intervalSeconds * 1000,
    };
  }

  if (await isBlacklistedContact({ phone: nextMessage.phone })) {
    const now = new Date();
    await prisma.$transaction([
      prisma.bulkWhatsappOutboundMessage.update({
        where: { id: nextMessage.id },
        data: {
          status: BulkWhatsappMessageStatus.CANCELLED,
          errorMessage: "Kara liste — pazarlama mesajı gönderilmedi",
        },
      }),
      prisma.bulkWhatsappCampaign.update({
        where: { id: campaignId },
        data: { lastProcessedAt: now },
      }),
    ]);
    const done = await finalizeCampaignIfDone(campaignId);
    return {
      ok: true as const,
      skipped: "blacklist" as const,
      done,
      status: done ? BulkWhatsappCampaignStatus.COMPLETED : campaign.status,
      sentCount: campaign.sentCount,
      failedCount: campaign.failedCount,
      totalCount: campaign.totalCount,
      waitMs: intervalMs,
    };
  }

  const customerName = await resolveBulkGreetingName(
    nextMessage.phone,
    nextMessage.customerName
  );
  const renderedBody = renderBulkWhatsappMessage({
    body: campaign.messageBody,
    customerName,
    salutation: campaign.salutation,
    appendTimestamp: campaign.appendTimestamp,
    useCustomerName: campaign.useCustomerName,
    now: new Date(),
  });

  const sendResult = await sendCustomerNotificationWhatsApp(
    nextMessage.phone,
    renderedBody
  );

  const now = new Date();
  if (sendResult.ok) {
    await prisma.$transaction([
      prisma.bulkWhatsappOutboundMessage.update({
        where: { id: nextMessage.id },
        data: {
          status: BulkWhatsappMessageStatus.SENT,
          renderedBody,
          sentAt: now,
          errorMessage: "",
        },
      }),
      prisma.bulkWhatsappCampaign.update({
        where: { id: campaignId },
        data: {
          sentCount: { increment: 1 },
          lastProcessedAt: now,
        },
      }),
    ]);
  } else {
    const errorMessage = sendResult.error ?? "WhatsApp gönderilemedi";
    await prisma.$transaction([
      prisma.bulkWhatsappOutboundMessage.update({
        where: { id: nextMessage.id },
        data: {
          status: BulkWhatsappMessageStatus.FAILED,
          renderedBody,
          errorMessage,
        },
      }),
      prisma.bulkWhatsappCampaign.update({
        where: { id: campaignId },
        data: {
          failedCount: { increment: 1 },
          lastProcessedAt: now,
        },
      }),
    ]);
  }

  const updated = await prisma.bulkWhatsappCampaign.findUnique({
    where: { id: campaignId },
    select: {
      status: true,
      sentCount: true,
      failedCount: true,
      totalCount: true,
      intervalSeconds: true,
    },
  });

  const done = await finalizeCampaignIfDone(campaignId);

  return {
    ok: true as const,
    done,
    status: done
      ? BulkWhatsappCampaignStatus.COMPLETED
      : updated?.status ?? campaign.status,
    sentCount: updated?.sentCount ?? campaign.sentCount,
    failedCount: updated?.failedCount ?? campaign.failedCount,
    totalCount: updated?.totalCount ?? campaign.totalCount,
    waitMs: (updated?.intervalSeconds ?? campaign.intervalSeconds) * 1000,
    lastMessage: {
      customerName: nextMessage.customerName,
      phone: nextMessage.phone,
      success: sendResult.ok,
      error: sendResult.ok ? null : sendResult.error ?? null,
    },
  };
}

export async function runScheduledBulkWhatsappCampaigns() {
  const campaigns = await prisma.bulkWhatsappCampaign.findMany({
    where: {
      status: {
        in: [
          BulkWhatsappCampaignStatus.SCHEDULED,
          BulkWhatsappCampaignStatus.RUNNING,
        ],
      },
      scheduleEnabled: true,
    },
    orderBy: { createdAt: "asc" },
  });

  let activated = 0;
  let processed = 0;

  for (const campaign of campaigns) {
    if (!isBulkWhatsappScheduleWindowOpen(campaign)) continue;

    if (campaign.status === BulkWhatsappCampaignStatus.SCHEDULED) {
      await prisma.bulkWhatsappCampaign.update({
        where: { id: campaign.id },
        data: {
          status: BulkWhatsappCampaignStatus.RUNNING,
          startedAt: new Date(),
        },
      });
      activated += 1;
    }

    const result = await processBulkWhatsappCampaignNext(campaign.id);
    if (result.ok && !result.waitingSchedule) {
      processed += 1;
    }
  }

  return { checked: campaigns.length, activated, processed };
}

export async function setBulkWhatsappCampaignStatus(
  campaignId: string,
  status: BulkWhatsappCampaignStatus
) {
  const now = new Date();
  const data: Prisma.BulkWhatsappCampaignUpdateInput = { status };

  if (status === BulkWhatsappCampaignStatus.RUNNING) {
    data.startedAt = now;
    data.pausedAt = null;
    data.stoppedAt = null;
  } else if (status === BulkWhatsappCampaignStatus.PAUSED) {
    data.pausedAt = now;
  } else if (status === BulkWhatsappCampaignStatus.STOPPED) {
    data.stoppedAt = now;
    await prisma.bulkWhatsappOutboundMessage.updateMany({
      where: {
        campaignId,
        status: BulkWhatsappMessageStatus.PENDING,
      },
      data: {
        status: BulkWhatsappMessageStatus.CANCELLED,
      },
    });
  }

  return prisma.bulkWhatsappCampaign.update({
    where: { id: campaignId },
    data,
  });
}
