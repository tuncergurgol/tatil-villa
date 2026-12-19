import type { VillaDayOccupancy } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  buildDaySnapshotsForPeriod,
} from "@/lib/tatildeyiz-period-import";
import {
  applyPeriodMetaFallback,
  buildPeriodMetaFallbackFromPeriods,
  scrapeExternalVillaPage,
  type ScrapedVillaPage,
} from "@/lib/external-villa-page-scrape";
import {
  dateKeyToDbDate,
  dbDateToDateKey,
  enumerateDateKeys,
} from "@/lib/villa-period-calendar";
import { persistVillaPricePeriods } from "@/lib/villa-period-persist";
import type { VillaPeriodImportResult } from "@/lib/tatildeyiz-period-import-runner";
import { loadConfirmedBookingProtectedDateKeys } from "@/lib/confirmed-booking-occupancy-guard";
import { reapplyConfirmedBookingReservedOccupancy } from "@/lib/villa-occupancy-service";
import type { ExternalLinkSyncMode } from "@/lib/external-link-sync-mode";
import {
  ExternalVillaNoPriceInfoError,
  warningDeclaresNoPublishedPrice,
} from "@/lib/external-villa-no-price-info";

export function scrapedPageHasReliablePeriods(scraped: ScrapedVillaPage): boolean {
  return scraped.periods.length > 0;
}

export function scrapedPageIsOccupancyOnly(scraped: ScrapedVillaPage): boolean {
  return scraped.periods.length === 0 && scraped.occupancyByDateKey.size > 0;
}

function throwIfNoPriceOnPage(
  scraped: ScrapedVillaPage,
  syncMode: ExternalLinkSyncMode
) {
  if (syncMode === "calendar") return;
  if (scrapedPageHasReliablePeriods(scraped)) return;
  if (syncMode === "calendar_and_price" && scrapedPageIsOccupancyOnly(scraped)) {
    return;
  }
  throw new ExternalVillaNoPriceInfoError();
}

export function scoreScrapedPageForPeriodImport(scraped: ScrapedVillaPage): number {
  if (scraped.periods.length === 0) return -1;
  const unreliable = scraped.warnings.some(
    (warning) =>
      warning.includes("schema.org fiyatından yedek") ||
      warning.includes("tahmini periyot")
  );
  if (unreliable) return scraped.periods.length;
  return scraped.periods.length * 100;
}

function countOccupancyFromMap(occupancyByDateKey: Map<string, VillaDayOccupancy>) {
  let bookedDays = 0;
  let optionDays = 0;
  for (const status of occupancyByDateKey.values()) {
    if (status === "BOOKED") bookedDays += 1;
    if (status === "OPTION") optionDays += 1;
  }
  return {
    dayCount: occupancyByDateKey.size,
    bookedDays,
    optionDays,
  };
}

/** Mevcut fiyat periyotlarını koruyarak harici takvim doluluğunu üzerine yazar. */
export async function applyExternalPageOccupancyOverlay(
  villaId: string,
  occupancyByDateKey: Map<string, VillaDayOccupancy>,
  options?: { checkInDateKeys?: ReadonlySet<string> }
): Promise<{ updatedDays: number }> {
  const protectedDateKeys =
    await loadConfirmedBookingProtectedDateKeys(villaId);
  const checkInDateKeys = options?.checkInDateKeys;
  const updates = [];

  const occupiedKeys = [...occupancyByDateKey.entries()]
    .filter(([, status]) => status === "BOOKED" || status === "OPTION")
    .map(([dateKey]) => dateKey)
    .sort();
  const overlayKeys =
    occupiedKeys.length > 0
      ? enumerateDateKeys(occupiedKeys[0]!, occupiedKeys.at(-1)!)
      : [];

  for (const dateKey of overlayKeys) {
    if (protectedDateKeys.has(dateKey)) continue;
    const occupancyStatus = occupancyByDateKey.get(dateKey);
    const nextStatus =
      occupancyStatus === "BOOKED" || occupancyStatus === "OPTION"
        ? occupancyStatus
        : "EMPTY";
    updates.push(
      prisma.villaPricePeriodDay.updateMany({
        where: {
          villaId,
          date: dateKeyToDbDate(dateKey),
        },
        data: {
          occupancyStatus: nextStatus,
          ...(checkInDateKeys
            ? { occupancyCheckIn: checkInDateKeys.has(dateKey) }
            : nextStatus === "EMPTY"
              ? { occupancyCheckIn: false }
              : {}),
        },
      })
    );
  }

  if (updates.length === 0) {
    return { updatedDays: 0 };
  }

  const results = await prisma.$transaction(updates);
  const updatedDays = results.reduce((sum, item) => sum + item.count, 0);
  return { updatedDays };
}

export type ExternalVillaPageImportResult = VillaPeriodImportResult & {
  strategy: ScrapedVillaPage["strategy"];
  sourceHost: string;
  warnings: string[];
};

function countOccupancyDays(scraped: ScrapedVillaPage) {
  let dayCount = 0;
  let bookedDays = 0;
  let optionDays = 0;

  for (const period of scraped.periods) {
    const snapshots = buildDaySnapshotsForPeriod(
      period,
      scraped.occupancyByDateKey
    );
    dayCount += snapshots.length;
    for (const item of snapshots) {
      if (item.snapshot.occupancyStatus === "BOOKED") bookedDays += 1;
      if (item.snapshot.occupancyStatus === "OPTION") optionDays += 1;
    }
  }

  return { dayCount, bookedDays, optionDays };
}

async function loadExistingOccupancyByDateKey(
  villaId: string
): Promise<{
  occupancyByDateKey: Map<string, VillaDayOccupancy>;
  checkInDateKeys: Set<string>;
}> {
  const days = await prisma.villaPricePeriodDay.findMany({
    where: { villaId },
    select: { date: true, occupancyStatus: true, occupancyCheckIn: true },
  });
  const occupancyByDateKey = new Map<string, VillaDayOccupancy>();
  const checkInDateKeys = new Set<string>();
  for (const day of days) {
    const key = dbDateToDateKey(day.date);
    occupancyByDateKey.set(key, day.occupancyStatus);
    if (day.occupancyCheckIn) checkInDateKeys.add(key);
  }
  return { occupancyByDateKey, checkInDateKeys };
}

/**
 * Public villa sayfasından fiyat / takvim aktarır.
 * syncMode: calendar_and_price | calendar | price
 */
export async function importVillaPeriodsFromExternalPage(
  villaId: string,
  pageUrl: string,
  options?: { dryRun?: boolean; syncMode?: ExternalLinkSyncMode }
): Promise<ExternalVillaPageImportResult> {
  const dryRun = options?.dryRun ?? false;
  const syncMode = options?.syncMode ?? "calendar_and_price";

  const villa = await prisma.villa.findUnique({
    where: { id: villaId },
    select: { id: true },
  });
  if (!villa) {
    throw new Error("Villa bulunamadı");
  }

  const existingPeriods = await prisma.villaPricePeriod.findMany({
    where: { villaId },
    select: {
      prepaymentRate: true,
      commissionRate: true,
      minStayNights: true,
      cleaningDayCount: true,
      cleaningFee: true,
      cleaningFeeCurrency: true,
      damageDeposit: true,
      damageDepositCurrency: true,
      extraBedFee: true,
      extraBedFeeCurrency: true,
      petCleaningFee: true,
      petCleaningFeeCurrency: true,
    },
  });

  const scraped = await scrapeExternalVillaPage(pageUrl);
  const scrapedCheckIns = scraped.checkInDateKeys ?? new Set<string>();

  if (syncMode === "calendar") {
    if (scraped.occupancyByDateKey.size === 0) {
      throw new Error("Sayfadan takvim müsaitliği bulunamadı");
    }
    const { dayCount, bookedDays, optionDays } = countOccupancyFromMap(
      scraped.occupancyByDateKey
    );
    if (dryRun) {
      return {
        periodCount: 0,
        dayCount,
        bookedDays,
        optionDays,
        strategy: scraped.strategy,
        sourceHost: scraped.sourceHost,
        warnings: scraped.warnings,
      };
    }
    const { updatedDays } = await applyExternalPageOccupancyOverlay(
      villaId,
      scraped.occupancyByDateKey,
      { checkInDateKeys: scrapedCheckIns }
    );
    await reapplyConfirmedBookingReservedOccupancy(villaId);
    return {
      periodCount: 0,
      dayCount: updatedDays,
      bookedDays,
      optionDays,
      strategy: scraped.strategy,
      sourceHost: scraped.sourceHost,
      warnings: scraped.warnings,
    };
  }

  if (syncMode === "price") {
    throwIfNoPriceOnPage(scraped, syncMode);
    const existingFallback = buildPeriodMetaFallbackFromPeriods(existingPeriods);
    applyPeriodMetaFallback(scraped.periods, existingFallback);
    const existing = await loadExistingOccupancyByDateKey(villaId);
    const dayCount = scraped.periods.reduce((sum, period) => {
      return (
        sum +
        buildDaySnapshotsForPeriod(period, existing.occupancyByDateKey).length
      );
    }, 0);
    if (dryRun) {
      return {
        periodCount: scraped.periods.length,
        dayCount,
        bookedDays: 0,
        optionDays: 0,
        strategy: scraped.strategy,
        sourceHost: scraped.sourceHost,
        warnings: scraped.warnings,
      };
    }
    await persistVillaPricePeriods({
      villaId,
      periods: scraped.periods,
      occupancyByDateKey: existing.occupancyByDateKey,
      checkInDateKeys: existing.checkInDateKeys,
    });
    await reapplyConfirmedBookingReservedOccupancy(villaId);
    return {
      periodCount: scraped.periods.length,
      dayCount,
      bookedDays: 0,
      optionDays: 0,
      strategy: scraped.strategy,
      sourceHost: scraped.sourceHost,
      warnings: scraped.warnings,
    };
  }

  if (scrapedPageIsOccupancyOnly(scraped)) {
    const { dayCount, bookedDays, optionDays } = countOccupancyFromMap(
      scraped.occupancyByDateKey
    );

    if (dryRun) {
      if (scraped.warnings.some((w) => warningDeclaresNoPublishedPrice(w))) {
        throw new ExternalVillaNoPriceInfoError();
      }
      return {
        periodCount: 0,
        dayCount,
        bookedDays,
        optionDays,
        strategy: scraped.strategy,
        sourceHost: scraped.sourceHost,
        warnings: scraped.warnings,
      };
    }

    const { updatedDays } = await applyExternalPageOccupancyOverlay(
      villaId,
      scraped.occupancyByDateKey,
      { checkInDateKeys: scrapedCheckIns }
    );
    await reapplyConfirmedBookingReservedOccupancy(villaId);

    if (scraped.warnings.some((w) => warningDeclaresNoPublishedPrice(w))) {
      throw new ExternalVillaNoPriceInfoError();
    }

    return {
      periodCount: 0,
      dayCount: updatedDays,
      bookedDays,
      optionDays,
      strategy: scraped.strategy,
      sourceHost: scraped.sourceHost,
      warnings: scraped.warnings,
    };
  }

  throwIfNoPriceOnPage(scraped, syncMode);

  const existingFallback = buildPeriodMetaFallbackFromPeriods(existingPeriods);
  applyPeriodMetaFallback(scraped.periods, existingFallback);

  const existingOccupancy =
    scraped.occupancyByDateKey.size === 0
      ? await loadExistingOccupancyByDateKey(villaId)
      : null;
  const occupancyByDateKey =
    existingOccupancy?.occupancyByDateKey ?? scraped.occupancyByDateKey;
  const checkInDateKeys =
    existingOccupancy?.checkInDateKeys ?? scrapedCheckIns;
  if (existingOccupancy && existingOccupancy.occupancyByDateKey.size > 0) {
    scraped.warnings.push(
      "Kaynak müsaitlik boştu; mevcut takvim doluluğu korundu"
    );
  }

  const { dayCount, bookedDays, optionDays } = countOccupancyDays({
    ...scraped,
    occupancyByDateKey,
  });

  if (dryRun) {
    return {
      periodCount: scraped.periods.length,
      dayCount,
      bookedDays,
      optionDays,
      strategy: scraped.strategy,
      sourceHost: scraped.sourceHost,
      warnings: scraped.warnings,
    };
  }

  await persistVillaPricePeriods({
    villaId,
    periods: scraped.periods,
    occupancyByDateKey,
    checkInDateKeys,
  });
  await reapplyConfirmedBookingReservedOccupancy(villaId);

  return {
    periodCount: scraped.periods.length,
    dayCount,
    bookedDays,
    optionDays,
    strategy: scraped.strategy,
    sourceHost: scraped.sourceHost,
    warnings: scraped.warnings,
  };
}

export async function importExternalVillaOccupancyFromPage(
  villaId: string,
  pageUrl: string
): Promise<ExternalVillaPageImportResult> {
  return importVillaPeriodsFromExternalPage(villaId, pageUrl, {
    syncMode: "calendar",
  });
}
