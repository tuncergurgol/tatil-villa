/**
 * Villa Sefa soran Muhammed sohbetinde YumYum'u manuel moda alır.
 * WhatsApp'a HİÇ mesaj göndermez.
 */
import { prisma } from "../lib/db";
import { ASSISTANT_STATUS_MANUAL } from "../lib/tatil-assistant-manual";

async function main() {
  const conversations = await prisma.tatilAssistantConversation.findMany({
    where: {
      OR: [
        { guestName: { contains: "muhammed", mode: "insensitive" } },
        { guestName: { contains: "Muhammed", mode: "insensitive" } },
        {
          messages: {
            some: {
              content: { contains: "sefa", mode: "insensitive" },
            },
          },
        },
      ],
    },
    include: {
      messages: {
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { role: true, content: true, createdAt: true },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 20,
  });

  const targets = conversations.filter((row) => {
    const blob = [
      row.guestName ?? "",
      ...row.messages.map((m) => m.content),
    ]
      .join("\n")
      .toLocaleLowerCase("tr-TR");
    return blob.includes("sefa") || blob.includes("muhammed");
  });

  if (!targets.length) {
    console.log("Eşleşen sohbet yok");
    return;
  }

  for (const row of targets) {
    await prisma.tatilAssistantConversation.update({
      where: { id: row.id },
      data: { status: ASSISTANT_STATUS_MANUAL },
    });
    console.log(
      JSON.stringify(
        {
          id: row.id,
          guestName: row.guestName,
          guestPhone: row.guestPhone,
          status: ASSISTANT_STATUS_MANUAL,
          sample: row.messages[0]?.content?.slice(0, 80),
        },
        null,
        2
      )
    );
  }
  console.log(`paused=${targets.length} (no whatsapp send)`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
