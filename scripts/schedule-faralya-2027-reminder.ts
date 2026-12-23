import { prisma } from "../lib/db";
import { seasonWatchStage } from "../lib/customer-reminder-rules";

const PHONE = "+4917661943551";
const NAME = "Atilla Kacan";
const YEAR = "2027";

async function main() {
  const tail = PHONE.replace(/\D/g, "").slice(-10);
  const existing = await prisma.tatilAssistantConversation.findFirst({
    where: {
      OR: [
        { guestPhone: { contains: tail } },
        { whatsappChatId: { contains: tail } },
      ],
    },
    orderBy: { updatedAt: "desc" },
  });

  const conversation = existing
    ? await prisma.tatilAssistantConversation.update({
        where: { id: existing.id },
        data: {
          guestName: existing.guestName?.trim() || NAME,
          guestPhone: existing.guestPhone?.trim() || PHONE,
          status: "active",
        },
      })
    : await prisma.tatilAssistantConversation.create({
        data: {
          channel: "whatsapp",
          guestName: NAME,
          guestPhone: PHONE,
          status: "active",
          searchState: {
            guestName: NAME,
            guestPhone: PHONE,
            phoneCollected: true,
            helpAsked: true,
          },
        },
      });

  const data = {
    kind: "price",
    status: "scheduled",
    stage: seasonWatchStage(YEAR),
    guestName: conversation.guestName || NAME,
    guestPhone: conversation.guestPhone || PHONE,
    checkIn: "",
    checkOut: "",
    regionLabel: "Faralya",
    regionSlugs: ["faralya"],
    villaLabel: "Denize Yakın",
    nextRunAt: null,
    closedReason: "",
    note: "",
    lastMessageAt: new Date(),
  };

  const open = await prisma.customerReminder.findFirst({
    where: {
      conversationId: conversation.id,
      kind: "price",
      status: "scheduled",
      stage: seasonWatchStage(YEAR),
    },
  });

  if (open) {
    await prisma.customerReminder.update({ where: { id: open.id }, data });
  } else {
    await prisma.customerReminder.create({
      data: { ...data, conversationId: conversation.id },
    });
  }

  console.log(`faralya ${YEAR} reminder ready`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : "reminder failed");
    await prisma.$disconnect();
    process.exit(1);
  });
