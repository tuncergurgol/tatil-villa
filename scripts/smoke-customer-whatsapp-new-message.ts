/**
 * Smoke: Yeni Mesaj URL ve metin doğrulaması.
 * Çalıştır: npx tsx scripts/smoke-customer-whatsapp-new-message.ts
 */
import assert from "node:assert/strict";
import {
  CUSTOMER_WHATSAPP_INBOX_PATH,
  customerWhatsappInboxUrl,
  normalizeCustomerWhatsappMessageBody,
  validateCustomerWhatsappMessageBody,
} from "../lib/customer-whatsapp-types";

const encoded = customerWhatsappInboxUrl("+905551112233");
assert.equal(encoded.startsWith(`${CUSTOMER_WHATSAPP_INBOX_PATH}?`), true);
assert.match(encoded, /phone=/);
assert.doesNotMatch(encoded, /\+90/);
assert.match(encoded, /%2B905551112233/);

assert.equal(customerWhatsappInboxUrl("  "), CUSTOMER_WHATSAPP_INBOX_PATH);
assert.equal(
  normalizeCustomerWhatsappMessageBody("  merhaba\u00a0villa  "),
  "merhaba villa"
);

assert.equal(validateCustomerWhatsappMessageBody(" Rezervasyonunuz hazır "), "Rezervasyonunuz hazır");

assert.throws(
  () => validateCustomerWhatsappMessageBody("   "),
  /Mesaj boş olamaz/
);
assert.throws(
  () => validateCustomerWhatsappMessageBody("x".repeat(4001)),
  /4000 karakter/
);

console.log("smoke-customer-whatsapp-new-message: OK");
