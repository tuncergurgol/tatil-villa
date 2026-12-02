export type NarrationFormat = "reel" | "promo";

export type NarrationScene = {
  overlay: string;
  speech: string;
  minSeconds: number;
  /** Bu cümle hangi fotoğrafla eşlensin. Örn. Jakuzi. */
  photoHint?: string;
};

function normalizeName(value: string): string {
  return value.toLocaleLowerCase("tr-TR").replaceAll("ı", "i");
}

export function isBungalovMasal(name: string): boolean {
  return normalizeName(name).includes("bungalov masal");
}

function placeLabel(location: string): string {
  const part = location.split(",")[0]?.trim();
  return part || "bu bölge";
}

function bungalovMasalReel(): NarrationScene[] {
  return [
    {
      minSeconds: 4,
      overlay: "Fethiye'de saklı bir masal",
      photoHint: "Dış görünüş",
      speech:
        "Fethiye'de hem doğanın içinde hem merkeze bu kadar yakın kaç yer var?",
    },
    {
      minSeconds: 7,
      overlay: "Tam korunaklı özel havuz",
      photoHint: "Havuz",
      speech:
        "Bungalov Masal, gözlerden uzak sakin bir kaçamak arayanlar için tasarlanmış.",
    },
    {
      minSeconds: 7,
      overlay: "2 kişilik · Jakuzili · 1+1",
      photoHint: "Jakuzi",
      speech:
        "İki kişilik kapasitesi, jakuzisi ve huzurlu ortamıyla özellikle çiftler ve balayı için birebir.",
    },
    {
      minSeconds: 7,
      overlay: "Market 500 m · Çalış 5 km · Ölüdeniz 18 km",
      speech:
        "İhtiyaçlara ve plajlara dakikalar içinde ulaşırken akşam evine huzura dönüyorsun.",
    },
    {
      minSeconds: 7,
      overlay: "Tarihleri seç, masalını planla",
      speech:
        "Sen de Fethiye'de kafa dinleyeceğin o rotayı arıyorsan, detaylar ve müsaitlik için ilana göz at.",
    },
  ];
}

function bungalovMasalPromo(): NarrationScene[] {
  return [
    {
      minSeconds: 12,
      overlay: "Fethiye · Bungalov Masal",
      speech:
        "Bazen tatilden beklediğin tek şey; kalabalıktan uzaklaşmak, derin bir nefes almak ve kendini gerçekten dinlendirmektir. Fethiye'de yer alan Bungalov Masal, tam da bu his için kapılarını açıyor.",
    },
    {
      minSeconds: 14,
      overlay: "Korunaklı özel havuz ve jakuzi",
      photoHint: "Jakuzi",
      speech:
        "Bir artı bir planı ve iki kişilik kapasitesiyle mahremiyeti ön planda tutan bungalovda, korunaklı özel havuz ve jakuzi günün her saatinde keyifli anlar sunuyor. İster sabah kahveni bahçede iç, ister akşam jakuzide günün yorgunluğunu bırak.",
    },
    {
      minSeconds: 14,
      overlay: "En az 3 gece · Ev konforu",
      speech:
        "Ev konforunu aratmayan detaylar, temiz ve özenli bir yaşam alanı. Üstelik en az üç gecelik konaklama kurgusuyla aceleye gelmeyen, gerçekten dinlendirici bir tatil planı yapmanı sağlıyor.",
    },
    {
      minSeconds: 12,
      overlay: "Market 500 m · Çalış 5 km · Ölüdeniz 18 km",
      speech:
        "Konum avantajı da cabası. Markete beş yüz metre, Çalış Plajı'na beş kilometre, Karaot'a yedi kilometre ve Ölüdeniz'e on sekiz kilometre mesafede. Hem Fethiye'nin keyfini çıkarabilir hem de sessizliğe geri dönebilirsin.",
    },
    {
      minSeconds: 12,
      overlay: "Tatil Villacısı · Bungalov Masal",
      speech:
        "Giriş çıkış saatleri, depozito ve konaklama kuralları gibi tüm detaylar ilan sayfasında açık. Tarihlerini seçmek ve yerini ayırtmak için Tatil Villacısı üzerinden Bungalov Masal'ı inceleyebilirsin.",
    },
  ];
}

function genericReel(name: string, location: string, guests: number, bedrooms: number): NarrationScene[] {
  const place = placeLabel(location);
  return [
    {
      minSeconds: 4,
      overlay: `${place} içinde saklı bir kaçamak`,
      speech: `${place} içinde, kalabalıktan biraz uzak ama her şeye yakın bir tatil arıyorsan doğru yerdesin.`,
    },
    {
      minSeconds: 6,
      overlay: "Sakin ve özel bir alan",
      speech: `${name}, gözlerden uzak sakin bir kaçamak arayanlar için hazırlanmış.`,
    },
    {
      minSeconds: 6,
      overlay: `${guests} kişilik · ${bedrooms} oda`,
      speech: `${guests} kişilik kapasitesi ve huzurlu ortamıyla tatilini kendi temponda yaşarsın.`,
    },
    {
      minSeconds: 6,
      overlay: location || place,
      speech: "Günün sonunda aynı sakinliğe, kendi alanına dönüyorsun.",
    },
    {
      minSeconds: 6,
      overlay: "Tarihleri seç, yerini ayırt",
      speech: "Detaylar ve müsaitlik için ilana göz at, tarihini şimdiden ayırt.",
    },
  ];
}

function genericPromo(name: string, location: string, guests: number, bedrooms: number): NarrationScene[] {
  const place = placeLabel(location);
  return [
    {
      minSeconds: 10,
      overlay: `${name}`,
      speech: `${place} bölgesinde yer alan ${name}, kalabalıktan uzaklaşıp gerçekten dinlenmek isteyenler için kapılarını açıyor.`,
    },
    {
      minSeconds: 12,
      overlay: `${guests} kişilik · ${bedrooms} oda`,
      speech: `${guests} kişilik kapasitesi ve ${bedrooms} odasıyla mahremiyeti ön planda tutuyor. Sabahı yavaş, akşamı huzurlu geçirebileceğin bir düzen.`,
    },
    {
      minSeconds: 10,
      overlay: "Ev konforu",
      speech: "Temiz ve özenli yaşam alanı, tatili aceleye getirmeden dinlenmen için hazır.",
    },
    {
      minSeconds: 10,
      overlay: location || place,
      speech: `${place} çevresinin keyfini çıkardıktan sonra yine kendi sessizliğine dönebilirsin.`,
    },
    {
      minSeconds: 10,
      overlay: "Tarihini seç",
      speech: `Konaklama koşulları ilan sayfasında açık. Tarihlerini seçmek için ${name} ilanına göz at.`,
    },
  ];
}

export function buildNarrationScenes(input: {
  format: NarrationFormat;
  name: string;
  location: string;
  guests: number;
  bedrooms: number;
}): NarrationScene[] {
  if (isBungalovMasal(input.name)) {
    return input.format === "promo" ? bungalovMasalPromo() : bungalovMasalReel();
  }
  return input.format === "promo"
    ? genericPromo(input.name, input.location, input.guests, input.bedrooms)
    : genericReel(input.name, input.location, input.guests, input.bedrooms);
}
