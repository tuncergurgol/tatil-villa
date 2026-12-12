import assert from "node:assert/strict";
import { looksLikeExplicitNewOptionRequest } from "../lib/tatil-assistant-guest-notice";

const silent = [
  "Tamamdır",
  "Tamam efendim",
  "05.07.2027-10.07.2027 arası",
  "2 kişilik",
  "Aile",
  "Tamamdır ben gönderiyorum ücreti",
  "Dekontu birazdan atarım",
  "Kaş",
  "Fiyat doğru mu",
];

for (const text of silent) {
  assert.equal(
    looksLikeExplicitNewOptionRequest(text),
    false,
    `sessiz kalmalı: ${text}`
  );
}

const open = [
  "Yeni seçenek bakar mısınız",
  "Başka seçenek var mı",
  "Farklı bir villa isterim",
  "Başka villa bakar mısınız",
  "Villa arıyorum",
  "Yeni talep açalım",
  "Seçenek gönderir misiniz",
];

for (const text of open) {
  assert.equal(
    looksLikeExplicitNewOptionRequest(text),
    true,
    `yeni seçenek sayılmalı: ${text}`
  );
}

console.log("smoke-assistant-payment-guest: ok");
