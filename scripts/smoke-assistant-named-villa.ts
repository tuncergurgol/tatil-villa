import assert from "node:assert/strict";
import { extractPartyKind } from "../lib/tatil-assistant-flow";
import {
  classifyAltOptionsReply,
  matchNamedVilla,
  type AssistantVillaCatalogItem,
} from "../lib/tatil-assistant-villa-request";
import {
  assistantMissingVillaPriceOfferMessage,
  ASSISTANT_VILLA_PRICE_WATCH_CONFIRM,
} from "../lib/tatil-assistant-format";

assert.equal(extractPartyKind("balayı"), "family");
assert.equal(extractPartyKind("Balayi"), "family");

const catalog: AssistantVillaCatalogItem[] = [
  {
    id: "1",
    name: "Villa Sefa",
    regionId: "r1",
    regionSlug: "karakoy",
    regionName: "Karaköy",
  },
  {
    id: "2",
    name: "Villa Ada",
    regionId: "r2",
    regionSlug: "kas",
    regionName: "Kaş",
  },
];

const hit = matchNamedVilla("sefa villa karaköy muğla fiyat bilgisi alıcaktım", catalog);
assert.equal(hit?.id, "1");
assert.equal(hit?.name, "Villa Sefa");

assert.equal(classifyAltOptionsReply("Hayır, Villa Sefa yı istiyorum"), "no");
assert.equal(classifyAltOptionsReply("Evet, farklı seçenek sun"), "yes");

const offer = assistantMissingVillaPriceOfferMessage("Villa Sefa");
assert.match(offer, /Villa Sefa'da fiyatlar henüz belirlenmedi/);
assert.match(offer, /Farklı seçenekler sunmamı ister misiniz/);
assert.equal(
  ASSISTANT_VILLA_PRICE_WATCH_CONFIRM,
  "Fiyat Bilgisi geldiğinde size bilgi vereceğim efendim."
);

console.log("smoke-assistant-named-villa ok");
