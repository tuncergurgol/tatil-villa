/** Müşteri "evet" demeden aramaya yazılmayan kişi, bölge veya tarih. */
export type AssistantPendingConfirm = {
  question: string;
  checkIn?: string;
  checkOut?: string;
  party?: boolean;
  adults?: number;
  children?: number;
  babies?: number;
  regionSlugs?: string[];
};

export type AssistantSearchState = {
  guestName?: string;
  /** Ad alındıktan sonra "Nasıl yardımcı olabilirim?" soruldu. */
  helpAsked?: boolean;
  guestPhone?: string;
  guestEmail?: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  babies?: number;
  /** "Kaç kişilik" cevabı. Kapasite, yetişkin ve çocuk sayısı netleşince hesaplanır. */
  provisionalGuests?: number;
  /** Yetişkin, çocuk ve bebek sayısı alındı. */
  countsCollected?: boolean;
  /** Dağılım sorusunda sayı ve rol ayrı mesajlarda gelirse birleştirmek için. */
  pendingPartyCount?: number;
  pendingPartyRole?: "adults" | "children" | "babies";
  /** Aile, arkadaş grubu veya farketmez. */
  partyKind?: "family" | "friends" | "any";
  /** Kişi sayısı sorusuna "farketmez" denildi; kapasite filtresi yok. */
  guestsAny?: boolean;
  /** Kapasite ve bir üst kapasite. Birden fazla sayı yazıldıysa yalnızca onlar. */
  partySizes?: number[];
  regionSlugs?: string[];
  /** Seçilen yerin il, ilçe ve mahalle zinciri. */
  regionTrail?: {
    il?: { name: string; slug: string };
    ilce?: { name: string; slug: string };
    mahalle?: { name: string; slug: string };
  };
  /** Bölge sorusuna "farketmez" denildi; tüm bölgeler aranır. */
  regionAny?: boolean;
  /** Özellik istenmedi. En uygun fiyatlı villalar gönderilir. */
  economicSearch?: boolean;
  amenityNames?: string[];
  /** "Bungalov olmasın" gibi dışlanacak tesis kategorileri veya tip adları. */
  excludeFacilityCategoryNames?: string[];
  amenitiesCollected?: boolean;
  /** Son arama bu özelliklerle villa bulamadı. Yeni özellik eski listeyi değiştirir. */
  unmetAmenities?: boolean;
  phoneCollected?: boolean;
  /** Bu sorguda WhatsApp ile gönderilmiş villa id'leri. */
  sentVillaIds?: string[];
  /** "Başka yok mu" ile kaç ek liste gönderildi. En fazla 3. */
  moreOptionRounds?: number;
  /** Kriter içermeyen yeni bir villa talebi; eski arama geçmişten geri yüklenmez. */
  freshIntake?: boolean;
  /** "Ocak başı" gibi yaklaşık bir dönemden sonra net tarih soruldu. */
  askedNetDates?: boolean;
  /** "Bugün girişli" denildi; çıkış için gece sayısı bekleniyor. */
  awaitingNights?: boolean;
  /** Kısaltma veya göreli tarihten üretilen, henüz onaylanmamış okuma. */
  pendingConfirm?: AssistantPendingConfirm;
  /** Sırada bekleyen diğer onay soruları. */
  confirmQueue?: AssistantPendingConfirm[];
  /** Seçenek linklerinin gideceği public site. Anlaşılamazsa Tatildeyiz. */
  siteKey?: string;
  publicDomain?: string;
  publicBrand?: string;
  /** Müşterinin adını verdiği villa. */
  requestedVillaId?: string;
  requestedVillaName?: string;
  /** Fiyat yok: farklı seçenek teklifine cevap bekleniyor. */
  awaitingAltOptions?: boolean;
};
