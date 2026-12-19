import assert from "node:assert/strict";
import {
  buildLlmsTxt,
  buildSearchEngineVerification,
  canonicalOriginFromDomain,
  createIndexNowKey,
  indexNowKeyLocation,
} from "../lib/search-discovery";

const origin = canonicalOriginFromDomain("www.tatildeyiz.com.tr");
assert.equal(origin, "https://www.tatildeyiz.com.tr");

const key = createIndexNowKey("www.tatildeyiz.com.tr");
assert.equal(key.length, 32);
assert.match(key, /^[a-f0-9]{32}$/);
assert.equal(
  indexNowKeyLocation(origin, key),
  "https://www.tatildeyiz.com.tr/indexnow-key.txt"
);

const verification = buildSearchEngineVerification({
  googleSearchConsoleCode: "gsc",
  bingWebmasterCode: "bing123",
  yandexWebmasterCode: "yandex123",
});
assert.equal(verification?.google, "gsc");
const multi = buildSearchEngineVerification({
  googleSearchConsoleCode:
    "google-site-verification=aaa, bbb",
});
assert.deepEqual(multi?.google, ["aaa", "bbb"]);
assert.equal(verification?.yandex, "yandex123");
assert.equal(verification?.other?.["msvalidate.01"], "bing123");

const llmsTz = buildLlmsTxt({
  origin,
  brandName: "Tatildeyiz",
  description: "Kiralık villa",
  villaCount: 10,
  siteKey: "tatildeyiz",
});
assert.match(llmsTz, /llms-full\.txt/);
assert.match(llmsTz, /\/tur/);
assert.match(llmsTz, /sitemap\.xml/);

const llmsGlamp = buildLlmsTxt({
  origin: canonicalOriginFromDomain("www.glampingturkey.com"),
  brandName: "Glamping Turkey",
  description: "Bungalov",
  villaCount: 4,
  siteKey: "glamping-turkey",
  listingNoun: "tesis",
  listingPlural: "Tesisler",
});
assert.doesNotMatch(llmsGlamp, /\/tur\b/);
assert.match(llmsGlamp, /bungalov/i);

console.log("smoke-search-discovery: OK");
