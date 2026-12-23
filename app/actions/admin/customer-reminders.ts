"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/db";

export async function closeCustomerReminderAction(id: string) {
  await requireAdmin();
  await prisma.customerReminder.update({
    where: { id },
    data: {
      status: "closed",
      closedReason: "manual",
      nextRunAt: null,
    },
  });
  revalidatePath("/admin/musteri-yonetimi/hatirlatma");
  return { success: true };
}
