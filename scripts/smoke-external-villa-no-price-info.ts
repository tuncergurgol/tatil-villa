import assert from "node:assert/strict";
import {
  EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE,
  ExternalVillaNoPriceInfoError,
  isExternalVillaNoPriceInfoError,
  messageIsExternalVillaNoPriceInfo,
  reportTextMentionsNoPriceInfo,
} from "../lib/external-villa-no-price-info";
import {
  scrapedPageHasReliablePeriods,
  scrapedPageIsOccupancyOnly,
} from "../lib/external-villa-page-import-runner";
import type { ScrapedVillaPage } from "../lib/external-villa-page-scrape";

assert.equal(
  new ExternalVillaNoPriceInfoError().message,
  EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE
);
assert.ok(isExternalVillaNoPriceInfoError(new ExternalVillaNoPriceInfoError()));
assert.ok(messageIsExternalVillaNoPriceInfo(EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE));
assert.ok(reportTextMentionsNoPriceInfo("Link 1: FİYAT BİLGİSİ YOK"));
assert.ok(!reportTextMentionsNoPriceInfo("Sayfadan fiyat periyodu bulunamadı"));

const emptyBoth = {
  sourceHost: "www.villayolu.com",
  strategy: "villayolu",
  pageTitle: "Test",
  periods: [],
  occupancyByDateKey: new Map(),
  warnings: [],
} satisfies ScrapedVillaPage;

assert.equal(scrapedPageHasReliablePeriods(emptyBoth), false);
assert.equal(scrapedPageIsOccupancyOnly(emptyBoth), false);

console.log("smoke-external-villa-no-price-info: OK");