import assert from "node:assert/strict";
import {
  resolvePublicMetadataTitle,
  stripRedundantDomainTitleSuffix,
} from "../lib/public-page-title";
import type { PublicSiteProfile } from "../lib/public-site-profile";

const site: PublicSiteProfile = {
  key: "balayi-villacisi",
  domain: "www.balayivillacisi.com",
  brandName: "Balayı Villacısı",
  seoTitle: "",
  seoDescription: "",
  heroTitle: "",
  heroImageUrl: "",
  logoUrl: "",
  faviconUrl: "",
  ogImageUrl: "",
  homeTheme: "theme-1",
  facilityCategoryFilter: [],
};

const doubled = resolvePublicMetadataTitle(
  "Kalkan Balayı Villaları | Balayı Villacısı",
  site
);
assert.deepEqual(doubled, {
  absolute: "Kalkan Balayı Villaları | Balayı Villacısı",
});

const plain = resolvePublicMetadataTitle("Kalkan Balayı Villaları", site);
assert.equal(plain, "Kalkan Balayı Villaları");

assert.equal(
  stripRedundantDomainTitleSuffix(
    "Tatildeyiz - Tatilin Keyfini Çıkarın | tatildeyiz.com.tr",
    { ...site, key: "tatildeyiz", brandName: "Tatildeyiz", domain: "www.tatildeyiz.com.tr" }
  ),
  "Tatildeyiz - Tatilin Keyfini Çıkarın"
);

console.log("smoke-public-page-title: OK");