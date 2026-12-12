import assert from "node:assert/strict";
import {
  extractChildAges,
  extractPartyKind,
  processFlowStep,
  setAssistantRegionCatalog,
  unknownServicePlace,
} from "../lib/tatil-assistant-flow";
import type { AssistantSearchState } from "../lib/tatil-assistant-types";

function partyState(total: number): AssistantSearchState {
  return {
    guestName: "Ayse Yilmaz",
    helpAsked: true,
    checkIn: "2026-08-10",
    checkOut: "2026-08-17",
    provisionalGuests: total,
    partyKind: "friends",
  };
}

const splitLines = processFlowStep("2\nyetişkin", partyState(2));
assert.equal(splitLines.handled, true);
if (splitLines.handled) {
  assert.equal(splitLines.state.adults, 2);
  assert.equal(splitLines.state.children, 0);
  assert.equal(splitLines.state.babies, 0);
  assert.equal(splitLines.state.countsCollected, true);
  assert.match(splitLines.reply, /WhatsApp numaranızı/);
}

const firstFragment = processFlowStep("2", partyState(2));
assert.equal(firstFragment.handled, true);
if (firstFragment.handled) {
  assert.equal(firstFragment.state.pendingPartyCount, 2);
  assert.equal(firstFragment.state.provisionalGuests, 2);
  assert.equal(firstFragment.state.countsCollected, undefined);
  assert.match(firstFragment.reply, /yetişkin mi, çocuk mu, bebek mi/);

  const secondFragment = processFlowStep("yetişkin", firstFragment.state, "2");
  assert.equal(secondFragment.handled, true);
  if (secondFragment.handled) {
    assert.equal(secondFragment.state.adults, 2);
    assert.equal(secondFragment.state.children, 0);
    assert.equal(secondFragment.state.babies, 0);
    assert.equal(secondFragment.state.countsCollected, true);
    assert.match(secondFragment.reply, /WhatsApp numaranızı/);
  }
}

const shortGroup = processFlowStep("2 yetişkin", partyState(4));
assert.equal(shortGroup.handled, true);
if (shortGroup.handled) {
  assert.equal(shortGroup.state.adults, 2);
  assert.equal(shortGroup.state.children, undefined);
  assert.equal(shortGroup.state.babies, undefined);
  assert.equal(shortGroup.state.countsCollected, false);
  assert.equal(shortGroup.state.provisionalGuests, 4);
  assert.match(shortGroup.reply, /Kalan 2 kişi için çocuk ve bebek sayısını/);

  const rest = processFlowStep("1 çocuk 1 bebek", shortGroup.state);
  assert.equal(rest.handled, true);
  if (rest.handled) {
    assert.equal(rest.state.adults, 2);
    assert.equal(rest.state.children, 1);
    assert.equal(rest.state.babies, 1);
    assert.equal(rest.state.countsCollected, true);
    assert.match(rest.reply, /WhatsApp numaranızı/);
  }
}

const separateShort = processFlowStep("yetişkin", partyState(4), "2");
assert.equal(separateShort.handled, true);
if (separateShort.handled) {
  assert.equal(separateShort.state.adults, 2);
  assert.equal(separateShort.state.provisionalGuests, 4);
  assert.match(separateShort.reply, /Kalan 2 kişi için çocuk ve bebek sayısını/);
}

const guests = processFlowStep("2", {
  guestName: "Ayse Yilmaz",
  helpAsked: true,
  checkIn: "2026-08-10",
  checkOut: "2026-08-17",
});
assert.equal(guests.handled, true);
if (guests.handled) {
  assert.equal(guests.state.provisionalGuests, 2);
  assert.match(guests.reply, /Aile mi, arkadaş grubu mu/);

  const pair = processFlowStep("AİLE", guests.state);
  assert.equal(pair.handled, true);
  if (pair.handled) {
    assert.equal(pair.state.adults, 2);
    assert.equal(pair.state.children, 0);
    assert.equal(pair.state.babies, 0);
    assert.equal(pair.state.countsCollected, true);
    assert.match(pair.reply, /WhatsApp numaranızı/);
    assert.doesNotMatch(pair.reply, /Yetişkin, çocuk ve bebek/);
  }
}

const fullSplit = processFlowStep("2\nyetişkin\n1\nçocuk\n1\nbebek", partyState(4));
assert.equal(fullSplit.handled, true);
if (fullSplit.handled) {
  assert.equal(fullSplit.state.adults, 2);
  assert.equal(fullSplit.state.children, 1);
  assert.equal(fullSplit.state.babies, 1);
  assert.equal(fullSplit.state.countsCollected, true);
  assert.match(fullSplit.reply, /WhatsApp numaranızı/);
}

const childrenFill = processFlowStep("2 çocuk", shortGroup.handled ? shortGroup.state : partyState(4));
assert.equal(childrenFill.handled, true);
if (childrenFill.handled) {
  assert.equal(childrenFill.state.adults, 2);
  assert.equal(childrenFill.state.children, 2);
  assert.equal(childrenFill.state.babies, 0);
  assert.equal(childrenFill.state.countsCollected, true);
}

assert.equal(extractPartyKind("AİLE"), "family");
assert.equal(extractPartyKind("Ailece"), "family");
assert.equal(extractPartyKind("ARKADAŞ"), "friends");
assert.equal(extractPartyKind("aile değil"), "friends");

setAssistantRegionCatalog([
  { id: "kas", parentId: null, level: "ILCE", name: "Kaş", slug: "kas" },
]);
const ageLine = "2 yetişkin iki çocuk çocuklar 6 8 yaşında";
assert.deepEqual(extractChildAges(ageLine), [6, 8]);
assert.equal(unknownServicePlace(ageLine, "awaiting_party_kind"), "");

const familyRequest = processFlowStep(
  "Selam aleyküm abi hayırlı akşamlar 26 Haziran giriş 3 temmuz çıkış 2 yetişkin 2 çocuk",
  { guestName: "Haluk Kabay", guestPhone: "+905347375813", phoneCollected: true }
);
assert.equal(familyRequest.handled, true);
if (familyRequest.handled) {
  assert.equal(familyRequest.state.adults, 2);
  assert.equal(familyRequest.state.children, 2);
  assert.equal(familyRequest.state.partyKind, "family");
  assert.equal(familyRequest.state.regionAny, true);
  assert.equal(familyRequest.state.economicSearch, true);
  assert.equal(familyRequest.readyToSearch, true);
  assert.match(familyRequest.reply, /Seçenekleri inceliyorum/);
  assert.doesNotMatch(familyRequest.reply, /Aile mi|arkadaş grubu|Hangi bölgede|hizmet veremiyoruz/);

  const suitable = processFlowStep("Uygun bir villa", familyRequest.state);
  assert.equal(suitable.handled, true);
  if (suitable.handled) {
    assert.equal(suitable.state.economicSearch, true);
    assert.deepEqual(suitable.state.amenityNames, []);
    assert.equal(suitable.readyToSearch, true);
    assert.doesNotMatch(suitable.reply, /özellik|Hangi bölgede|Aile mi/);
  }
}

const ages = processFlowStep(ageLine, {
  guestName: "Haluk Kabay",
  helpAsked: true,
  checkIn: "2027-06-26",
  checkOut: "2027-07-03",
  guestPhone: "+905347375813",
  phoneCollected: true,
});
assert.equal(ages.handled, true);
if (ages.handled) {
  assert.equal(ages.state.adults, 2);
  assert.equal(ages.state.children, 2);
  assert.equal(ages.state.partyKind, "family");
  assert.equal(ages.state.regionAny, true);
  assert.doesNotMatch(ages.reply, /Yaşın|hizmet veremiyoruz|Aile mi/);
  assert.equal(ages.readyToSearch, true);
}

console.log("assistant party detail smoke ok");
