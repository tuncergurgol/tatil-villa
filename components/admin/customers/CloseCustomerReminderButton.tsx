"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { closeCustomerReminderAction } from "@/app/actions/admin/customer-reminders";

export default function CloseCustomerReminderButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          await closeCustomerReminderAction(id);
          router.refresh();
        });
      }}
      className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
    >
      {pending ? "Kapatılıyor" : "Takibi kapat"}
    </button>
  );
}
