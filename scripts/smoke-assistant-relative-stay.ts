import assert from "node:assert/strict";
import {
  buildInferredConfirm,
  extractRelativeStay,
  extractMonthWeekCheckIn,
  extractShorthandParty,
  extractStayDates,
  extractSingleCheckInStay,
  extractExcludedFacilityCategories,
  isVagueStayPeriod,
  isConversationFarewell,
  AWAY_AUTO_REPLY,
  PLANNING_PAUSE_REPLIES,
  isPlanningPause,
  processFlowStep,
  unknownServicePlace,
  setAssistantRegionCatalog,
  searchCriteriaChanged,
  applyCriterionUpdate,
  assistantStoredCriteriaComplaintReply,
} from "../lib/tatil-assistant-flow";
import { ASSISTANT_FAREWELL_REPLY } from "../lib/tatil-assistant-format";
import type { AssistantSearchState } from "../lib/tatil-assistant-types";

const now = new Date(2026, 10, 19);
const phrase =
  "temmuzun ilk cumartesinden başlayıp bir sonraki cuma çıkmak istiyorum";
const expectedQuestion =
  "03 Temmuz 2027 Cumartesi Günü girişli 09 Temmuz 2027 Cuma günü çıkışlı 6 Gece doğru mudur";

function firstSaturday(year: number, monthIndex: number) {
  const first = new Date(year, monthIndex, 1);
  const offset = (6 - first.getDay() + 7) % 7;
  return new Date(year, monthIndex, 1 + offset);
}

function dateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const july2027 = firstSaturday(2027, 6);
assert.equal(july2027.getDay(), 6);
assert.equal(dateKey(july2027), "2027-07-03");

const stay = extractRelativeStay(phrase, now);
assert.equal(stay?.checkIn, "2027-07-03");
assert.equal(stay?.checkOut, "2027-07-09");
assert.equal(new Date(2027, 6, 9).getDay(), 5);

const onTheDay = extractRelativeStay(phrase, new Date(2027, 6, 3));
assert.equal(onTheDay?.checkIn, "2027-07-03");

const afterFirstSaturday = extractRelativeStay(phrase, new Date(2027, 6, 4));
const july2028 = firstSaturday(2028, 6);
assert.equal(afterFirstSaturday?.checkIn, dateKey(july2028));
assert.ok(dateKey(july2028) > "2027-07-04");

assert.equal(extractRelativeStay("temmuzun ilk cumartesi", now), null);
assert.equal(extractShorthandParty("6 yetişkin 2 çocuk"), null);
assert.deepEqual(extractShorthandParty("6 y 2 ç"), { adults: 6, children: 2 });
assert.deepEqual(extractShorthandParty("6y 2c"), { adults: 6, children: 2 });

setAssistantRegionCatalog([
  {
    id: "kayakoy",
    parentId: null,
    level: "ILCE",
    name: "Kayaköy",
    slug: "kayakoy",
  },
  {
    id: "mugla",
    parentId: null,
    level: "IL",
    name: "Muğla",
    slug: "mugla",
  },
]);

const opened: AssistantSearchState = { guestName: "Vedat", helpAsked: true };

const party = processFlowStep("6 y 2 ç villa arıyorum kayaköyden", opened, undefined, now);
assert.equal(party.handled, true);
if (party.handled) {
  assert.equal(party.reply, "6 yetişkin, 2 çocuk, Kayaköy bölgesi doğru mudur");
  assert.equal(party.state.adults, undefined);
  assert.equal(party.state.regionSlugs, undefined);
  assert.equal(party.state.pendingConfirm?.adults, 6);
  assert.equal(party.state.pendingConfirm?.children, 2);
  assert.deepEqual(party.state.pendingConfirm?.regionSlugs, ["kayakoy"]);

  const accepted = processFlowStep("evet", party.state, undefined, now);
  assert.equal(accepted.handled, true);
  if (accepted.handled) {
    assert.equal(accepted.state.adults, 6);
    assert.equal(accepted.state.children, 2);
    assert.equal(accepted.state.babies, 0);
    assert.equal(accepted.state.countsCollected, true);
    assert.deepEqual(accepted.state.regionSlugs, ["kayakoy"]);
    assert.equal(accepted.state.pendingConfirm, undefined);
    assert.match(accepted.reply, /Hangi tarihlerde konaklamak istiyorsunuz/);

    const dates = processFlowStep(phrase, accepted.state, undefined, now);
    assert.equal(dates.handled, true);
    if (dates.handled) {
      assert.equal(dates.reply, expectedQuestion);
      assert.equal(dates.state.checkIn, undefined);
      assert.equal(dates.state.adults, 6);
      assert.doesNotMatch(dates.reply, /hizmet veremiyoruz/);

      const confirmed = processFlowStep("evet", dates.state, undefined, now);
      assert.equal(confirmed.handled, true);
      if (confirmed.handled) {
        assert.equal(confirmed.state.checkIn, "2027-07-03");
        assert.equal(confirmed.state.checkOut, "2027-07-09");
        assert.match(confirmed.reply, /WhatsApp numaranızı/);
        assert.equal(confirmed.state.partyKind, "family");
        assert.deepEqual(confirmed.state.regionSlugs, ["kayakoy"]);
      }

      const rejected = processFlowStep("hayır", dates.state, undefined, now);
      assert.equal(rejected.handled, true);
      if (rejected.handled) {
        assert.equal(rejected.state.checkIn, undefined);
        assert.equal(rejected.state.pendingConfirm, undefined);
        assert.match(rejected.reply, /Tarihi tam anlayamadım/);
      }
    }
  }
}

const directDate = processFlowStep(phrase, opened, undefined, now);
assert.equal(directDate.handled, true);
if (directDate.handled) {
  assert.equal(directDate.reply, expectedQuestion);
  assert.doesNotMatch(directDate.reply, /hizmet veremiyoruz/);
}

const spelled = processFlowStep("6 yetişkin 2 çocuk", {
  guestName: "Vedat",
  helpAsked: true,
  checkIn: "2026-08-01",
  checkOut: "2026-08-08",
}, undefined, now);
assert.equal(spelled.handled, true);
if (spelled.handled) {
  assert.equal(spelled.state.pendingConfirm, undefined);
  assert.equal(spelled.state.adults, 6);
  assert.equal(spelled.state.children, 2);
  assert.doesNotMatch(spelled.reply, /doğru mudur/);
}

const outside = processFlowStep("parisden villa bakıyorum", opened, undefined, now);
assert.equal(outside.handled, true);
if (outside.handled) {
  assert.match(outside.reply, /Paris/);
  assert.match(outside.reply, /hizmet veremiyoruz/);
}

assert.equal(buildInferredConfirm(phrase, now)?.question, expectedQuestion);

const friday = new Date(2026, 10, 20);
const weekendPhrase =
  "Cumartesi giriş Pazar çıkış 1 gecelik 2 kişilik müsait villa";
const weekendQuestion =
  "21 Kasım 2026 Cumartesi Günü girişli 22 Kasım 2026 Pazar günü çıkışlı 1 Gece doğru mudur";

const weekend = extractRelativeStay(weekendPhrase, friday);
assert.equal(weekend?.checkIn, "2026-11-21");
assert.equal(weekend?.checkOut, "2026-11-22");
assert.equal(
  extractRelativeStay("Cumartesi giriş Pazar çıkış 1 gecelik 2 kişilik müsaitliğ", friday)
    ?.checkIn,
  "2026-11-21"
);

const saturday = new Date(2026, 10, 21);
assert.equal(
  extractRelativeStay("cumartesi giriş pazar çıkış", saturday)?.checkIn,
  "2026-11-21"
);
assert.equal(
  extractRelativeStay("cuma giriş 2 gecelik", friday)?.checkOut,
  "2026-11-22"
);
assert.equal(extractRelativeStay("cumartesi ve pazar villa", friday), null);

const weekendTurn = processFlowStep(
  weekendPhrase,
  { guestName: "Vedat", helpAsked: true },
  undefined,
  friday
);
assert.equal(weekendTurn.handled, true);
if (weekendTurn.handled) {
  assert.equal(weekendTurn.reply, weekendQuestion);
  assert.equal(weekendTurn.state.checkIn, undefined);
  assert.equal(weekendTurn.state.provisionalGuests, 2);
  assert.doesNotMatch(weekendTurn.reply, /Tarihi tam anlayamadım/);

  const acceptedWeekend = processFlowStep("evet", weekendTurn.state, undefined, friday);
  assert.equal(acceptedWeekend.handled, true);
  if (acceptedWeekend.handled) {
    assert.equal(acceptedWeekend.state.checkIn, "2026-11-21");
    assert.equal(acceptedWeekend.state.checkOut, "2026-11-22");
    assert.equal(acceptedWeekend.state.provisionalGuests, 2);
    assert.match(acceptedWeekend.reply, /Aile mi, arkadaş grubu mu/);

    const pair = processFlowStep("arkadaş", acceptedWeekend.state, undefined, friday);
    assert.equal(pair.handled, true);
    if (pair.handled) {
      assert.equal(pair.state.adults, 2);
      assert.equal(pair.state.children, 0);
      assert.equal(pair.state.babies, 0);
      assert.match(pair.reply, /WhatsApp numaranızı/);
      assert.equal(pair.state.regionAny, true);
      assert.doesNotMatch(pair.reply, /Yetişkin, çocuk ve bebek/);
    }
  }
}

setAssistantRegionCatalog([]);

const todayPhrase =
  "bugün girişli ısıtmalı villa talebi vardır 2 y 2 c Fethiye olacak";
const todayTurn = processFlowStep(
  todayPhrase,
  {
    guestName: "Vedat",
    helpAsked: true,
    checkIn: "2026-08-01",
    checkOut: "2026-08-08",
    amenityNames: ["Deniz Manzarası"],
    amenitiesCollected: true,
    regionSlugs: ["kalkan"],
  },
  undefined,
  friday
);
assert.equal(todayTurn.handled, true);
if (todayTurn.handled) {
  assert.equal(todayTurn.reply, "Kaç gece konaklamak istiyorsunuz.");
  assert.equal(todayTurn.state.checkIn, "2026-11-20");
  assert.equal(todayTurn.state.checkOut, undefined);
  assert.equal(todayTurn.state.awaitingNights, true);
  assert.deepEqual(todayTurn.state.amenityNames, ["Isıtmalı Havuz"]);
  assert.deepEqual(todayTurn.state.regionSlugs, ["fethiye"]);
  assert.equal(todayTurn.state.adults, 2);
  assert.equal(todayTurn.state.children, 2);
  assert.equal(todayTurn.state.pendingConfirm, undefined);

  const nights = processFlowStep("3", todayTurn.state, undefined, friday);
  assert.equal(nights.handled, true);
  if (nights.handled) {
    assert.equal(nights.state.checkOut, "2026-11-23");
    assert.equal(nights.state.awaitingNights, false);
    assert.match(nights.reply, /WhatsApp numaranızı/);
    assert.equal(nights.state.partyKind, "family");
    assert.deepEqual(nights.state.amenityNames, ["Isıtmalı Havuz"]);
  }
}

const statedNights = processFlowStep(
  "bugün girişli 3 gece",
  { guestName: "Vedat", helpAsked: true },
  undefined,
  friday
);
assert.equal(statedNights.handled, true);
if (statedNights.handled) {
  assert.equal(statedNights.state.checkIn, "2026-11-20");
  assert.equal(statedNights.state.checkOut, "2026-11-23");
  assert.equal(statedNights.state.awaitingNights, false);
  assert.match(statedNights.reply, /Kaç kişilik/);
}

const dateAsk: AssistantSearchState = {
  guestName: "Ayse Yilmaz",
  helpAsked: true,
  guestPhone: "+905433301620",
  phoneCollected: true,
};
const pausing = processFlowStep("Şimdilik düşünmüyoruz", dateAsk);
assert.equal(pausing.handled, true);
if (pausing.handled) {
  assert.equal(pausing.reply, PLANNING_PAUSE_REPLIES.inviting);
  assert.equal(pausing.readyToSearch, false);
  assert.equal(pausing.state.checkIn, undefined);
  assert.doesNotMatch(pausing.reply, /Hangi tarihlerde|Tarihi tam anlayamadım/);
}

const pausingSoft = processFlowStep(
  "Şimdilik düşünmüyoruz bakalım",
  dateAsk,
  undefined,
  new Date(),
  { hasPriorStay: true }
);
assert.equal(pausingSoft.handled, true);
if (pausingSoft.handled) {
  assert.equal(pausingSoft.reply, PLANNING_PAUSE_REPLIES.open);
  assert.equal(pausingSoft.readyToSearch, false);
}

const pausingKnown = processFlowStep(
  "Şimdilik düşünmüyoruz",
  dateAsk,
  undefined,
  new Date(),
  { hasPriorStay: true }
);
assert.equal(pausingKnown.handled, true);
if (pausingKnown.handled) assert.equal(pausingKnown.reply, PLANNING_PAUSE_REPLIES.warm);

const pausingShort = processFlowStep("Şimdilik yok", dateAsk);
assert.equal(pausingShort.handled, true);
if (pausingShort.handled) assert.equal(pausingShort.reply, PLANNING_PAUSE_REPLIES.short);

const pausingDate = processFlowStep("Tarihimiz belli değil", dateAsk);
assert.equal(pausingDate.handled, true);
if (pausingDate.handled) assert.equal(pausingDate.reply, PLANNING_PAUSE_REPLIES.discount);

assert.equal(isPlanningPause("villa düşünüyoruz"), false);
assert.equal(isPlanningPause("Sadece Villa mı"), false);

const awayText =
  "Merhaba, mesajınız için teşekkür ederiz. Şu anda müsait değiliz, en kısa zamanda cevap vereceğiz.";
setAssistantRegionCatalog([
  { id: "kas", parentId: null, level: "ILCE", name: "Kaş", slug: "kas" },
]);
assert.equal(unknownServicePlace(awayText, "awaiting_dates"), "");
const away = processFlowStep(awayText, dateAsk);
assert.equal(away.handled, true);
if (away.handled) {
  assert.equal(away.reply, AWAY_AUTO_REPLY);
  assert.equal(away.readyToSearch, false);
  assert.doesNotMatch(away.reply, /Hangi tarihlerde|Zaman|hizmet veremiyoruz/);
}
setAssistantRegionCatalog([]);

const december2026 = new Date(2026, 11, 7);
assert.deepEqual(extractMonthWeekCheckIn("HAZİRAN 3. HAFTA", december2026), {
  checkIn: "2027-06-21",
  needsNights: true,
});
assert.deepEqual(extractMonthWeekCheckIn("haziran 1. hafta", december2026), {
  checkIn: "2027-06-01",
  needsNights: true,
});
assert.deepEqual(extractMonthWeekCheckIn("haziran 2. hafta", december2026), {
  checkIn: "2027-06-08",
  needsNights: true,
});
assert.deepEqual(extractMonthWeekCheckIn("haziran 4. hafta", december2026), {
  checkIn: "2027-06-28",
  needsNights: true,
});
assert.deepEqual(extractMonthWeekCheckIn("temmuzun son haftası", december2026), {
  checkIn: "2027-07-24",
  needsNights: true,
});
assert.deepEqual(extractMonthWeekCheckIn("ağustos ilk hafta", december2026), {
  checkIn: "2027-08-01",
  needsNights: true,
});

setAssistantRegionCatalog([
  { id: "kas", parentId: null, level: "ILCE", name: "Kaş", slug: "kas" },
]);
assert.equal(unknownServicePlace("Haziran 3. hafta", "awaiting_dates"), "");

const weekPhrase = processFlowStep("Haziran 3. hafta", dateAsk, undefined, december2026);
assert.equal(weekPhrase.handled, true);
if (weekPhrase.handled) {
  assert.equal(weekPhrase.reply, "Kaç gece konaklamak istiyorsunuz.");
  assert.equal(weekPhrase.state.checkIn, "2027-06-21");
  assert.equal(weekPhrase.state.awaitingNights, true);
  assert.equal(weekPhrase.state.checkOut, undefined);
}
setAssistantRegionCatalog([]);

const augustNow = new Date(2026, 11, 7);
assert.deepEqual(extractStayDates("6-15 ağustos"), {
  checkIn: "2027-08-06",
  checkOut: "2027-08-15",
});
assert.deepEqual(extractStayDates("Ağustos 6-15 arası"), {
  checkIn: "2027-08-06",
  checkOut: "2027-08-15",
});
assert.deepEqual(extractExcludedFacilityCategories("Bungalov olmasın"), [
  "Bungalov",
]);
assert.equal(isVagueStayPeriod("Antalya civarı istiyorum"), false);

setAssistantRegionCatalog([
  { id: "antalya", parentId: null, level: "IL", name: "Antalya", slug: "antalya" },
]);

const cihanReady: AssistantSearchState = {
  guestName: "Cihan",
  helpAsked: true,
  checkIn: "2027-08-06",
  checkOut: "2027-08-15",
  adults: 2,
  children: 2,
  countsCollected: true,
  partyKind: "family",
  regionAny: true,
  amenitiesCollected: true,
  phoneCollected: true,
  guestPhone: "+905551234567",
  sentVillaIds: ["v1", "v2"],
};

const noBungalov = processFlowStep("Bungalov olmasın", cihanReady, undefined, augustNow);
assert.equal(noBungalov.handled, true);
if (noBungalov.handled) {
  assert.equal(noBungalov.readyToSearch, true);
  assert.deepEqual(noBungalov.state.excludeFacilityCategoryNames, ["Bungalov"]);
}

const antalya = processFlowStep("Antalya civarı istiyorum", cihanReady, undefined, augustNow);
assert.equal(antalya.handled, true);
if (antalya.handled) {
  assert.equal(antalya.readyToSearch, true);
  assert.deepEqual(antalya.state.regionSlugs, ["antalya"]);
  assert.equal(antalya.state.regionAny, false);
}

const farewell = processFlowStep("İyi günler", cihanReady, undefined, augustNow);
assert.equal(farewell.handled, true);
if (farewell.handled) {
  assert.equal(farewell.reply, ASSISTANT_FAREWELL_REPLY);
  assert.equal(farewell.readyToSearch, false);
}
assert.equal(isConversationFarewell("İyi günler"), true);

const before = applyCriterionUpdate(cihanReady, "Bungalov olmasın");
assert.equal(searchCriteriaChanged(cihanReady, before), true);

const dateGripe = assistantStoredCriteriaComplaintReply(
  { ...cihanReady, checkIn: "2027-08-06", checkOut: "2027-08-15" },
  "Tarih yazdım ya"
);
assert.ok(dateGripe?.reply.includes("06.08.2027"));
assert.equal(dateGripe?.readyToSearch, false);

const gripeTurn = processFlowStep("Tarih yazdım ya", cihanReady, undefined, augustNow);
assert.equal(gripeTurn.handled, true);
if (gripeTurn.handled) {
  assert.ok(gripeTurn.reply.includes("kayıtlı"));
  assert.equal(gripeTurn.readyToSearch, false);
}

setAssistantRegionCatalog([]);

assert.deepEqual(extractSingleCheckInStay("01.08.2027", augustNow), {
  checkIn: "2027-08-01",
  needsNights: true,
});
assert.deepEqual(extractSingleCheckInStay("01.08.2027 5 gün", augustNow), {
  checkIn: "2027-08-01",
  checkOut: "2027-08-06",
  needsNights: false,
});
assert.equal(extractSingleCheckInStay("6-15 ağustos", augustNow), null);

const singleDateTurn = processFlowStep("01.08.2027", dateAsk, undefined, augustNow);
assert.equal(singleDateTurn.handled, true);
if (singleDateTurn.handled) {
  assert.equal(singleDateTurn.reply, "Kaç gece konaklamak istiyorsunuz.");
  assert.equal(singleDateTurn.state.checkIn, "2027-08-01");
  assert.equal(singleDateTurn.state.awaitingNights, true);
  assert.equal(singleDateTurn.state.checkOut, undefined);

  const fiveDays = processFlowStep("5 gün", singleDateTurn.state, undefined, augustNow);
  assert.equal(fiveDays.handled, true);
  if (fiveDays.handled) {
    assert.equal(fiveDays.state.checkIn, "2027-08-01");
    assert.equal(fiveDays.state.checkOut, "2027-08-06");
    assert.equal(fiveDays.state.awaitingNights, false);
    assert.match(fiveDays.reply, /Kaç kişilik/);
  }
}

const together = processFlowStep("01.08.2027 5 gün", dateAsk, undefined, augustNow);
assert.equal(together.handled, true);
if (together.handled) {
  assert.equal(together.state.checkIn, "2027-08-01");
  assert.equal(together.state.checkOut, "2027-08-06");
  assert.equal(together.state.awaitingNights, false);
  assert.match(together.reply, /Kaç kişilik/);
}

console.log("assistant relative stay smoke ok");
