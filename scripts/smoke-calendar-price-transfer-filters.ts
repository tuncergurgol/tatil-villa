/**
 * Takvim/fiyat aktarım sütun filtreleri.
 *
 *   npx tsx scripts/smoke-calendar-price-transfer-filters.ts
 */
import {
  applyCalendarPriceTransferColumnFilters,
  emptyCalendarPriceTransferColumnFilters,
} from "../lib/calendar-price-transfer-filters";
import type { CalendarPriceTransferRow } from "../lib/queries/calendar-price-transfer";

function row(
  overrides: Partial<CalendarPriceTransferRow> &
    Pick<CalendarPriceTransferRow, "id" | "name">
): CalendarPriceTransferRow {
  return {
    villaId: 1,
    originalName: "",
    documentNo: "",
    active: true,
    whatsapp: {
      groupId: "",
      groupName: "",
      differentName: false,
      connected: false,
    },
    ical: null,
    links: [],
    lastSyncedAt: null,
    reportMessage: "",
    hasError: false,
    reportWarning: false,
    isUpdated: false,
    ...overrides,
  };
}

const rows: CalendarPriceTransferRow[] = [
  row({
    id: "v1",
    villaId: 1,
    name: "Villa White House",
    originalName: "Villa Capo House",
    documentNo: "07-5487",
  }),
  row({
    id: "v2",
    villaId: 17,
    name: "Villa Mandalina",
    originalName: "HILL VILLAS-Mandalina",
    documentNo: "",
  }),
];

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function main() {
  const byOriginalField = applyCalendarPriceTransferColumnFilters(rows, {
    ...emptyCalendarPriceTransferColumnFilters,
    originalNameSearch: "capo",
  });
  assert(
    byOriginalField.length === 1 && byOriginalField[0]?.id === "v1",
    "originalNameSearch finds Capo House"
  );

  const byVillaSearchOriginal = applyCalendarPriceTransferColumnFilters(rows, {
    ...emptyCalendarPriceTransferColumnFilters,
    villaSearch: "Capo",
  });
  assert(
    byVillaSearchOriginal.length === 1 && byVillaSearchOriginal[0]?.id === "v1",
    "villaSearch also matches original name"
  );

  const byName = applyCalendarPriceTransferColumnFilters(rows, {
    ...emptyCalendarPriceTransferColumnFilters,
    villaSearch: "White House",
  });
  assert(byName.length === 1 && byName[0]?.id === "v1", "villaSearch matches display name");

  console.log("smoke-calendar-price-transfer-filters: OK");
}

main();
