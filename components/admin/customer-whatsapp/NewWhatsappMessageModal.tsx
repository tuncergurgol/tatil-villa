"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCirclePlus, X } from "lucide-react";
import { startCustomerWhatsappChat } from "@/app/actions/admin/customer-whatsapp-inbox";
import TurkishPhoneField, {
  normalizeTurkishPhoneFieldValue,
} from "@/components/admin/ui/TurkishPhoneField";
import {
  CUSTOMER_WHATSAPP_MESSAGE_MAX,
  customerWhatsappInboxUrl,
  normalizeCustomerWhatsappMessageBody,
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
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const [phone, setPhone] = useState(initialPhone);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    setPhone(initialPhone);
    setMessage("");
    setError(null);
    const timer = window.setTimeout(() => {
      messageRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, initialPhone]);

  if (!open) return null;

  function handleStart() {
    const normalized = normalizeTurkishPhoneFieldValue(phone);
    if (!normalized) {
      setError("Telefon numarası yazın");
      return;
    }
    const body = normalizeCustomerWhatsappMessageBody(message);
    if (!body) {
      setError("Göndermek için bir mesaj yazın");
      return;
    }
    if (body.length > CUSTOMER_WHATSAPP_MESSAGE_MAX) {
      setError("Mesaj 4000 karakterden uzun olamaz");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await startCustomerWhatsappChat(normalized, body);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      if (onStarted) {
        onStarted({ chat: result.chat, messages: result.messages });
        onClose();
        return;
      }
      onClose();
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

        <form
          className="space-y-4 px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            handleStart();
          }}
        >
          <p className="text-sm text-gray-600">
            Müşteri WhatsApp hattından mesaj göndermek için telefon numarasını
            ve metni yazın. Gönderince gelen kutusunda yazışma açılır.
          </p>
          <TurkishPhoneField
            label="Telefon Numarası"
            value={phone}
            onChange={setPhone}
            focusPalette="teal"
            required
          />
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-gray-700">
              Mesaj
            </span>
            <textarea
              ref={messageRef}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={5}
              required
              placeholder="Müşteriye gönderilecek mesajı yazın..."
              className="w-full resize-y rounded-xl border border-gray-200 bg-[#f5f7fa] px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </label>
          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MessageCirclePlus className="h-4 w-4" />
              )}
              Gönder
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
