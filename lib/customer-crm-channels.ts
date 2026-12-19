/** Sabit CRM ulaşım kanalı kimlikleri (migration ile seed edilir). */
export const CRM_CONTACT_CHANNEL_IDS = {
  SIZI_ARAYALIM: "channel_sizi_arayalim",
  FACEBOOK_LEAD: "channel_facebook_lead",
  REZERVASYON: "channel_rezervasyon",
  UYGUNLUK_ARA: "channel_uygunluk_ara",
} as const;

export const CRM_TAG_NAMES = {
  KONAKLAMA: "KONAKLAMA",
  KARA_LISTE: "KARA LİSTE",
} as const;

/** Bozuk kayıttan kalan eski yazım. Yeni kayıt açılmaz; eşitlemede KARA LİSTE'ye taşınır. */
export const LEGACY_BLACKLIST_TAG_NAMES = ["KARA L?STE"] as const;

export const BLACKLIST_TAG_NAMES = [
  CRM_TAG_NAMES.KARA_LISTE,
  ...LEGACY_BLACKLIST_TAG_NAMES,
] as const;
