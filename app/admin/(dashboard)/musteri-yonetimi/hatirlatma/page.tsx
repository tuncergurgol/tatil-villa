import Link from "next/link";
import CloseCustomerReminderButton from "@/components/admin/customers/CloseCustomerReminderButton";
import { formatTurkishPhoneDisplay } from "@/lib/phone-utils";
import {
  listCustomerReminders,
  reminderKindLabel,
  reminderStateLabel,
  type ReminderListFilter,
} from "@/lib/queries/customer-reminders";

export const dynamic = "force-dynamic";

function readFilter(value: string | undefined, allowed: string[], fallback: string) {
  return allowed.includes(value ?? "") ? (value as string) : fallback;
}

function formatWhen(value: Date | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

function formatStay(checkIn: string, checkOut: string) {
  if (!checkIn) return "—";
  return checkOut ? `${checkIn} → ${checkOut}` : checkIn;
}

const KIND_LINKS = [
  { id: "all", label: "Tümü" },
  { id: "options", label: "Seçenek" },
  { id: "price", label: "Fiyat" },
];

const STATE_LINKS = [
  { id: "open", label: "Açık" },
  { id: "closed", label: "Kapanan" },
  { id: "all", label: "Hepsi" },
];

export default async function CustomerRemindersPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; state?: string }>;
}) {
  const params = await searchParams;
  const filter: ReminderListFilter = {
    kind: readFilter(params.kind, ["all", "options", "price"], "all") as ReminderListFilter["kind"],
    state: readFilter(params.state, ["open", "closed", "all"], "open") as ReminderListFilter["state"],
  };
  const { rows, counts } = await listCustomerReminders(filter);

  function href(next: Partial<ReminderListFilter>) {
    const kind = next.kind ?? filter.kind;
    const state = next.state ?? filter.state;
    const query = new URLSearchParams();
    if (kind !== "all") query.set("kind", kind);
    if (state !== "open") query.set("state", state);
    const text = query.toString();
    return text ? `/admin/musteri-yonetimi/hatirlatma?${text}` : "/admin/musteri-yonetimi/hatirlatma";
  }

  return (
    <div className="flex h-[calc(100dvh-3rem)] w-full flex-col overflow-hidden lg:h-[calc(100dvh-4rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <h1 className="text-lg font-semibold text-gray-900">Hatırlatma</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600">
            Seçenek gönderildikten 2 gün sonra saat 11:00’de bir kez sorulur. Erteleyen
            misafire bir hafta sonra tekrar sorulur. Vazgeçen misafirin takibi kapanır.
            Fiyatı henüz olmayan bölgede fiyat girilince misafire haber verilir.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800">
              Seçenek takibi {counts.optionsOpen}
            </span>
            <span className="rounded-full bg-sky-50 px-3 py-1 text-sky-800">
              Fiyat bekleyen {counts.priceOpen}
            </span>
            <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-700">
              Kapanan {counts.closed}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {KIND_LINKS.map((item) => (
              <Link
                key={item.id}
                href={href({ kind: item.id as ReminderListFilter["kind"] })}
                className={`rounded-lg px-3 py-1.5 text-sm ${
                  filter.kind === item.id
                    ? "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-700"
                }`}
              >
                {item.label}
              </Link>
            ))}
            <span className="mx-1 w-px bg-gray-200" />
            {STATE_LINKS.map((item) => (
              <Link
                key={item.id}
                href={href({ state: item.id as ReminderListFilter["state"] })}
                className={`rounded-lg px-3 py-1.5 text-sm ${
                  filter.state === item.id
                    ? "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-700"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-sm text-gray-500">
              Bu filtrede hatırlatma kaydı yok.
            </p>
          ) : (
            <table className="min-w-full text-left text-sm">
              <thead className="sticky top-0 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Misafir</th>
                  <th className="px-4 py-3 font-medium">Tür</th>
                  <th className="px-4 py-3 font-medium">Durum</th>
                  <th className="px-4 py-3 font-medium">Bölge</th>
                  <th className="px-4 py-3 font-medium">Tarih</th>
                  <th className="px-4 py-3 font-medium">Son yazışma</th>
                  <th className="px-4 py-3 font-medium">Sonraki</th>
                  <th className="px-4 py-3 font-medium" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-gray-100 align-top">
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">
                        {row.guestName || "İsimsiz"}
                      </div>
                      <div className="text-gray-500">
                        {row.guestPhone
                          ? formatTurkishPhoneDisplay(row.guestPhone)
                          : "Telefon yok"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-800">
                      {reminderKindLabel(row.kind)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-gray-900">{reminderStateLabel(row)}</div>
                      {row.note ? (
                        <div className="mt-1 text-xs text-rose-600">{row.note}</div>
                      ) : null}
                      {row.sentCount > 0 ? (
                        <div className="mt-1 text-xs text-gray-500">
                          Gönderim {row.sentCount}
                          {row.lastSentAt ? ` · ${formatWhen(row.lastSentAt)}` : ""}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-gray-800">
                      {row.regionLabel || "—"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-800">
                      {formatStay(row.checkIn, row.checkOut)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">
                      {formatWhen(row.lastMessageAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-800">
                      {formatWhen(row.nextRunAt)}
                    </td>
                    <td className="px-4 py-3">
                      {row.status === "closed" ? null : (
                        <CloseCustomerReminderButton id={row.id} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
