import Link from "next/link";
import CustomerReminderTable, {
  type CustomerReminderTableRow,
} from "@/components/admin/customers/CustomerReminderTable";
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
  const tableRows: CustomerReminderTableRow[] = rows.map((row) => ({
    id: row.id,
    guestName: row.guestName || "İsimsiz",
    guestPhone: row.guestPhone
      ? formatTurkishPhoneDisplay(row.guestPhone)
      : "Telefon yok",
    kindLabel: reminderKindLabel(row.kind),
    stateLabel: reminderStateLabel(row),
    note: row.note,
    sentLabel:
      row.sentCount > 0
        ? `Gönderim ${row.sentCount}${row.lastSentAt ? ` · ${formatWhen(row.lastSentAt)}` : ""}`
        : "",
    regionLabel: row.regionLabel || "—",
    stayLabel: formatStay(row.checkIn, row.checkOut),
    lastMessageLabel: formatWhen(row.lastMessageAt),
    nextRunLabel: formatWhen(row.nextRunAt),
    closed: row.status === "closed",
  }));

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
            <Link
              href={href({ kind: "options", state: "open" })}
              className={`rounded-full px-3 py-1 ${
                filter.kind === "options" && filter.state === "open"
                  ? "bg-amber-600 text-white"
                  : "bg-amber-50 text-amber-800"
              }`}
            >
              Seçenek takibi {counts.optionsOpen}
            </Link>
            <Link
              href={href({ kind: "price", state: "open" })}
              className={`rounded-full px-3 py-1 ${
                filter.kind === "price" && filter.state === "open"
                  ? "bg-sky-700 text-white"
                  : "bg-sky-50 text-sky-800"
              }`}
            >
              Fiyat bekleyen {counts.priceOpen}
            </Link>
            <Link
              href={href({ kind: "all", state: "closed" })}
              className={`rounded-full px-3 py-1 ${
                filter.kind === "all" && filter.state === "closed"
                  ? "bg-gray-900 text-white"
                  : "bg-gray-100 text-gray-700"
              }`}
            >
              Kapanan {counts.closed}
            </Link>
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
          {tableRows.length === 0 ? (
            <p className="px-5 py-10 text-sm text-gray-500">
              Bu filtrede hatırlatma kaydı yok.
            </p>
          ) : (
            <CustomerReminderTable rows={tableRows} />
          )}
        </div>
      </div>
    </div>
  );
}
