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

const tatildeyiz = {
  ...site,
  key: "tatildeyiz",
  brandName: "tatildeyiz.com.tr",
  domain: "www.tatildeyiz.com.tr",
};

assert.equal(
  stripRedundantDomainTitleSuffix(
    "Tatildeyiz - Tatilin Keyfini Çıkarın | tatildeyiz.com.tr",
    { ...tatildeyiz, brandName: "Tatildeyiz" }
  ),
  "Tatildeyiz - Tatilin Keyfini Çıkarın"
);

assert.deepEqual(
  resolvePublicMetadataTitle("Tatildeyiz - Tatilin Keyfini Çıkarın", tatildeyiz),
  { absolute: "Tatildeyiz - Tatilin Keyfini Çıkarın" }
);

assert.deepEqual(
  resolvePublicMetadataTitle(
    "Deniz Manzaralı Villalar | tatildeyiz.com.tr",
    tatildeyiz
  ),
  { absolute: "Deniz Manzaralı Villalar | Tatildeyiz" }
);

assert.deepEqual(
  resolvePublicMetadataTitle("Jakuzili Bungalov | Tatildeyiz", {
    ...site,
    key: "glamping-turkey",
    brandName: "Glamping Turkey",
    domain: "www.glampingturkey.com",
  }),
  { absolute: "Jakuzili Bungalov | Glamping Turkey" }
);

console.log("smoke-public-page-title: OK");