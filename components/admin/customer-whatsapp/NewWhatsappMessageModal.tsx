"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCirclePlus, X } from "lucide-react";
import { startCustomerWhatsappChat } from "@/app/actions/admin/customer-whatsapp-inbox";
import TurkishPhoneField, {
  normalizeTurkishPhoneFieldValue,
} from "@/components/admin/ui/TurkishPhoneField";
import {
  customerWhatsappInboxUrl,
  type CustomerWhatsappChat,
  type CustomerWhatsappMessage,
} from "@/lib/customer-whatsapp-types";

type Props = {
  open: boolean;
  initialPhone?: string;
  onClose: () => void;
  /** Gelen kutusundaysa sohbeti aynı ekranda aç */
  onStarted?: (payload: {
    chat: CustomerWhatsappChat;
    messages: CustomerWhatsappMessage[];
  }) => void;
};

export default function NewWhatsappMessageModal({
  open,
  initialPhone = "",
  onClose,
  onStarted,
}: Props) {
  const router = useRouter();
  const [phone, setPhone] = useState(initialPhone);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    setPhone(initialPhone);
    setError(null);
  }, [open, initialPhone]);

  if (!open) return null;

  function handleStart() {
    const normalized = normalizeTurkishPhoneFieldValue(phone);
    if (!normalized) {
      setError("Telefon numarası yazın");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await startCustomerWhatsappChat(normalized);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      if (onStarted) {
        onStarted({ chat: result.chat, messages: result.messages });
        onClose();
        return;
      }
      router.push(customerWhatsappInboxUrl(normalized));
    });
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div className="inline-flex items-center gap-2">
            <MessageCirclePlus className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-bold text-gray-900">Yeni Mesaj</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p className="text-sm text-gray-600">
            Müşteri WhatsApp hattından yeni bir yazışma başlatmak için telefon
            numarasını yazın.
          </p>
          <TurkishPhoneField
            label="Telefon Numarası"
            value={phone}
            onChange={setPhone}
            focusPalette="teal"
            required
          />
          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={handleStart}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCirclePlus className="h-4 w-4" />
            )}
            Sohbeti Aç
          </button>
        </div>
      </div>
    </div>
  );
}
