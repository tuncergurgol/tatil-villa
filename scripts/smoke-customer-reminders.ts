import assert from "node:assert/strict";
import {
  classifyReminderReply,
  followUpFitsBeforeStay,
  istanbulDateKey,
  optionsFollowUpMessage,
  priceReadyMessage,
  seasonPriceReadyMessage,
  seasonWatchYear,
  REMINDER_DECLINE_REPLY,
  REMINDER_POSTPONE_REPLY,
  reminderAtHour,
} from "../lib/customer-reminder-rules";

assert.equal(classifyReminderReply("Vazgeçtik"), "decline");
assert.equal(classifyReminderReply("bir kiralama yaptık"), "decline");
assert.equal(classifyReminderReply("Tuttuk"), "decline");
assert.equal(classifyReminderReply("yer tuttuk biz"), "decline");
assert.equal(classifyReminderReply("Karar veremedik"), "postpone");
assert.equal(classifyReminderReply("henüz inceleyemedik"), "postpone");
assert.equal(classifyReminderReply("daha sonraya erteledik"), "postpone");
assert.equal(classifyReminderReply("vazgeçtim 10 ağustos bakalım"), null);
assert.equal(classifyReminderReply("Kaş için 2 yetişkin bakar mısınız"), null);
assert.equal(
  REMINDER_DECLINE_REPLY,
  "Ne zaman isterseniz size yardım için hazırım."
);
assert.equal(
  REMINDER_POSTPONE_REPLY,
  "Aklınıza takılan her türlü konu için yardıma hazırım."
);

const afternoon = new Date("2026-12-02T12:00:00.000Z");
assert.equal(istanbulDateKey(afternoon), "2026-12-02");
const followUp = reminderAtHour(afternoon, 2, 11);
assert.equal(followUp.toISOString(), "2026-12-04T08:00:00.000Z");
assert.equal(followUpFitsBeforeStay("2026-12-10", followUp), true);
assert.equal(followUpFitsBeforeStay("2026-12-04", followUp), false);

const week = reminderAtHour(afternoon, 7, 11);
assert.equal(week.toISOString(), "2026-12-09T08:00:00.000Z");

assert.match(optionsFollowUpMessage("abc", "first"), /incele|villalar|seçenek/i);
assert.match(optionsFollowUpMessage("abc", "week"), /\?/);
assert.match(priceReadyMessage("Kaş"), /Kaş için fiyat bilgisi verildi/);
assert.match(priceReadyMessage(""), /bölge için fiyat bilgisi verildi/);
assert.equal(seasonWatchYear("season:2027"), "2027");
assert.equal(seasonWatchYear("wait"), "");
assert.equal(
  seasonPriceReadyMessage(
    "Faralya",
    "2027",
    "Hangi tarihlerde konaklamak istiyorsunuz."
  ),
  "Faralya için 2027 fiyatları girildi. Hangi tarihlerde konaklamak istiyorsunuz."
);

console.log("customer reminder smoke ok");
