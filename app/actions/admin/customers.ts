"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth-helpers";
import {
  isPhoneNumberLabel,
  normalizeStoredTurkishPhone,
  phoneLabelToStored,
} from "@/lib/phone-utils";
import { setCustomerBlacklist } from "@/lib/customer-blacklist";
import {
  chooseCustomerName,
  findCustomerByPhone,
  isDottedPlaceholderName,
  findCustomersByPhone,
  mergeCustomerGroup,
} from "@/lib/customer-crm";

export type CustomerActionState = {
  success?: boolean;
  error?: string;
  id?: string;
};

const optionalEmail = z
  .string()
  .optional()
  .default("")
  .refine(
    (value) => !value || z.string().email().safeParse(value).success,
    "Geçerli bir e-posta girin"
  );

const customerSchema = z.object({
  fullName: z.string().trim(),
  phone: z.string().optional().default(""),
  email: optionalEmail,
  contactChannelId: z.string().optional().default(""),
  active: z.enum(["true", "false"]).transform((value) => value === "true"),
  blacklisted: z
    .enum(["true", "false"])
    .optional()
    .default("false")
    .transform((value) => value === "true"),
});

function parseCustomerForm(formData: FormData) {
  const contactChannelId =
    (formData.get("contactChannelId") as string | null)?.trim() ?? "";

  return customerSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
    email: (formData.get("email") as string | null)?.trim() ?? "",
    contactChannelId,
    active: formData.get("active") ?? "true",
    blacklisted: formData.get("blacklisted") ?? "false",
  });
}

function toCustomerData(parsed: z.infer<typeof customerSchema>) {
  let fullName = parsed.fullName.trim();
  let phone = normalizeStoredTurkishPhone(parsed.phone);
  if (!phone && isPhoneNumberLabel(fullName)) {
    phone = phoneLabelToStored(fullName);
    fullName = "";
  }
  if (isDottedPlaceholderName(fullName)) fullName = "";
  return {
    fullName,
    phone,
    email: parsed.email.trim(),
    contactChannelId: parsed.contactChannelId || null,
    active: parsed.active,
  };
}

function revalidateCustomerPaths() {
  revalidatePath("/admin/musteri-yonetimi");
}

export async function createCustomer(
  _prev: CustomerActionState,
  formData: FormData
): Promise<CustomerActionState> {
  await requireAdmin();

  const parsed = parseCustomerForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Geçersiz form verisi" };
  }

  try {
    const fields = toCustomerData(parsed.data);
    const existing = fields.phone ? await findCustomerByPhone(fields.phone) : null;
    if (existing) {
      await prisma.customer.update({
        where: { id: existing.id },
        data: {
          fullName: chooseCustomerName(existing.fullName, fields.fullName),
          phone: fields.phone || existing.phone,
          email: fields.email.trim() || existing.email,
          contactChannelId: fields.contactChannelId || existing.contactChannelId,
          active: fields.active,
        },
      });
      await setCustomerBlacklist(existing.id, parsed.data.blacklisted);
      revalidateCustomerPaths();
      return { success: true, id: existing.id };
    }

    const created = await prisma.customer.create({
      data: { ...fields, firstContactAt: new Date() },
    });
    await setCustomerBlacklist(created.id, parsed.data.blacklisted);
    revalidateCustomerPaths();
    return { success: true, id: created.id };
  } catch {
    return { error: "Müşteri kaydedilemedi" };
  }
}

export async function updateCustomer(
  _prev: CustomerActionState,
  formData: FormData
): Promise<CustomerActionState> {
  await requireAdmin();

  const id = formData.get("id") as string;
  if (!id) return { error: "Kayıt bulunamadı" };

  const parsed = parseCustomerForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Geçersiz form verisi" };
  }

  try {
    const fields = toCustomerData(parsed.data);
    const current = await prisma.customer.findUnique({ where: { id } });
    if (!current) return { error: "Müşteri bulunamadı" };

    const matches = fields.phone ? await findCustomersByPhone(fields.phone) : [];
    const alreadySamePhone = matches.some((item) => item.id === id);
    if (matches.length > 0 && !alreadySamePhone) {
      return {
        error: "Bu telefon numarası başka bir müşteride kayıtlı. O kaydı açıp güncelleyin.",
      };
    }
    const survivor = matches.length > 1 ? await mergeCustomerGroup(matches) : current;
    if (!survivor) return { error: "Müşteri bulunamadı" };

    const editingSurvivor = survivor.id === id;
    await prisma.customer.update({
      where: { id: survivor.id },
      data: editingSurvivor
        ? fields
        : {
            fullName: chooseCustomerName(survivor.fullName, fields.fullName),
            phone: fields.phone || survivor.phone,
            email: fields.email.trim() || survivor.email,
            contactChannelId: fields.contactChannelId || survivor.contactChannelId,
            active: fields.active,
          },
    });
    await setCustomerBlacklist(survivor.id, parsed.data.blacklisted);
    revalidateCustomerPaths();
    return { success: true };
  } catch {
    return { error: "Müşteri güncellenemedi" };
  }
}

export async function deleteCustomer(id: string): Promise<CustomerActionState> {
  await requireAdmin();

  try {
    await prisma.customer.delete({ where: { id } });
    revalidateCustomerPaths();
    return { success: true };
  } catch {
    return { error: "Müşteri silinemedi" };
  }
}

export async function lookupCustomerByPhoneAction(phone: string) {
  await requireAdmin();

  const { lookupCustomerByPhone } = await import("@/lib/queries/customer-lookup");
  return lookupCustomerByPhone(phone);
}

export async function searchCustomersAction(input: {
  search?: string;
  status?: "all" | "active" | "passive";
  loyalty?: "all" | "none" | "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";
  name?: string;
  phone?: string;
  email?: string;
  channelId?: string;
  tagId?: string;
  date?: string;
  columnStatus?: "" | "active" | "passive" | "blacklist";
  page?: number;
  pageSize?: number;
}) {
  await requireAdmin();
  const { searchCustomerList } = await import("@/lib/queries/customers");
  return searchCustomerList(input);
}

export type CustomerStayBookingRow = {
  id: string;
  reservationNo: string;
  villaName: string;
  checkIn: string;
  checkOut: string;
};

export async function getCustomerStayBookingsAction(
  customerId: string
): Promise<{ ok: true; stays: CustomerStayBookingRow[] } | { ok: false; error: string }> {
  await requireAdmin();

  const id = customerId.trim();
  if (!id) return { ok: false, error: "Müşteri bulunamadı" };

  try {
    const bookings = await prisma.booking.findMany({
      where: {
        customerId: id,
        status: BookingStatus.CONFIRMED,
      },
      select: {
        id: true,
        externalCode: true,
        checkIn: true,
        checkOut: true,
        villa: { select: { name: true } },
      },
      orderBy: [{ checkIn: "desc" }],
    });

    const stays: CustomerStayBookingRow[] = bookings.map((booking) => ({
      id: booking.id,
      reservationNo:
        booking.externalCode != null ? String(booking.externalCode) : "-",
      villaName: booking.villa.name,
      checkIn: booking.checkIn.toISOString().slice(0, 10),
      checkOut: booking.checkOut.toISOString().slice(0, 10),
    }));

    return { ok: true, stays };
  } catch {
    return { ok: false, error: "Konaklamalar yüklenemedi" };
  }
}
