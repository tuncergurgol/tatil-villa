import { prisma } from "../lib/db";
import { messageCustomerName } from "../lib/bulk-whatsapp";

function usableName(raw: string) {
  const name = messageCustomerName(raw, true);
  if (!name) return "";
  const folded = name.toLocaleLowerCase("tr-TR");
  if (folded === "isimsiz" || folded.startsWith("isimsiz ")) return "";
  return name;
}

function phoneKey(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return "";
  const turkish =
    (digits.startsWith("90") && digits.length >= 12) ||
    (digits.startsWith("0") && digits.length === 11) ||
    (digits.startsWith("5") && digits.length === 10);
  return turkish ? `tr:${digits.slice(-10)}` : `full:${digits}`;
}

async function main() {
  const [customers, members, bookings] = await Promise.all([
    prisma.customer.findMany({
      select: { id: true, fullName: true, phone: true },
    }),
    prisma.memberAccount.findMany({
      where: { customerId: { not: null } },
      select: { id: true, customerId: true, fullName: true },
    }),
    prisma.booking.findMany({
      select: {
        customerId: true,
        guestName: true,
        guestPhone: true,
        checkIn: true,
      },
      orderBy: { checkIn: "desc" },
    }),
  ]);

  const byCustomerId = new Map<string, string[]>();
  const byPhone = new Map<string, string[]>();
  for (const booking of bookings) {
    const name = usableName(booking.guestName);
    if (!name) continue;
    if (booking.customerId) {
      const list = byCustomerId.get(booking.customerId) ?? [];
      list.push(name);
      byCustomerId.set(booking.customerId, list);
    }
    const key = phoneKey(booking.guestPhone);
    if (key) {
      const list = byPhone.get(key) ?? [];
      list.push(name);
      byPhone.set(key, list);
    }
  }

  const memberByCustomer = new Map(
    members.flatMap((member) =>
      member.customerId ? [[member.customerId, member] as const] : []
    )
  );

  let seen = 0;
  let updated = 0;
  let membersUpdated = 0;
  let noReservationName = 0;

  for (const customer of customers) {
    if (usableName(customer.fullName)) continue;
    seen += 1;
    const names = [
      ...(byCustomerId.get(customer.id) ?? []),
      ...(phoneKey(customer.phone) ? byPhone.get(phoneKey(customer.phone)) ?? [] : []),
    ];
    const nextName = names.find(Boolean) ?? "";
    if (!nextName) {
      noReservationName += 1;
      continue;
    }
    await prisma.customer.update({
      where: { id: customer.id },
      data: { fullName: nextName },
    });
    updated += 1;
    const member = memberByCustomer.get(customer.id);
    if (member && !usableName(member.fullName)) {
      await prisma.memberAccount.update({
        where: { id: member.id },
        data: { fullName: nextName },
      });
      membersUpdated += 1;
    }
  }

  console.log(
    `nameless ${seen} updated ${updated} members ${membersUpdated} noReservationName ${noReservationName}`
  );
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : "fill failed");
    await prisma.$disconnect();
    process.exit(1);
  });
