export const REMINDER_DECLINE_REPLY =
  "Ne zaman isterseniz size yardım için hazırım.";

export const REMINDER_POSTPONE_REPLY =
  "Aklınıza takılan her türlü konu için yardıma hazırım.";

const FIRST_FOLLOW_UPS = [
  "Seçeneklerimizi inceleyebildiniz mi? Uygun olanı birlikte netleştirebiliriz.",
  "Merhaba, paylaştığımız villalar aklınıza yattı mı? İsterseniz kaldığımız yerden devam edelim.",
  "Uygun olan seçeneklere bakabildiniz mi? Aklınıza takılan bir şey olursa buradayım.",
];

const WEEK_FOLLOW_UPS = [
  "Geçen haftaki seçenekleri değerlendirme fırsatınız oldu mu?",
  "Tatil planınız netleşti mi? İsterseniz seçeneklere birlikte tekrar bakalım.",
];

const FILLER =
  /^(biz|bizim|icin|ya|artik|lutfen|tesekkurler|tesekkur|sagolun|sagol|tamam|evet|hayir|yok|musait|degiliz|degilim)$/;

function fold(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function leftover(folded: string, phrase: string) {
  return folded
    .replace(phrase, " ")
    .split(/\s+/)
    .filter((word) => word && !FILLER.test(word))
    .join(" ");
}

function matchesPhrase(folded: string, phrases: string[]) {
  const ordered = [...phrases].sort((left, right) => right.length - left.length);
  for (const phrase of ordered) {
    if (folded === phrase || folded.includes(phrase)) {
      if (!leftover(folded, phrase)) return true;
    }
  }
  return false;
}

const DECLINE_PHRASES = [
  "vazgectim",
  "vazgectik",
  "vazgeciyoruz",
  "vazgec",
  "bir kiralama yaptik",
  "kiralama yaptik",
  "kiraladik",
  "yer tuttuk",
  "tuttuk",
  "rezervasyon yaptik",
  "rezervasyonumuzu yaptik",
  "baska yerden tuttuk",
  "baska yerden aldik",
  "gerek kalmadi",
  "artik istemiyoruz",
  "istemiyoruz",
  "istemiyorum",
  "iptal edelim",
  "iptal",
];

const POSTPONE_PHRASES = [
  "karar veremedik",
  "karar veremedim",
  "henuz karar vermedik",
  "henuz karar vermedim",
  "henuz inceleyemedik",
  "henuz inceleyemedim",
  "henuz bakamadik",
  "henuz bakamadim",
  "inceleyemedik",
  "inceleyemedim",
  "bakamadik",
  "bakamadim",
  "daha sonraya erteledik",
  "sonraya erteledik",
  "erteledik",
  "erteledim",
  "sonra bakariz",
  "sonraya biraktik",
  "dusunecegiz",
  "dusunuyoruz",
  "dusunuyoruz henuz",
];

/** Vazgeçme veya erteleme. Yeni tarih veya uzun bir talep bu kapsama girmez. */
export function classifyReminderReply(text: string): "decline" | "postpone" | null {
  const folded = fold(text);
  if (!folded || folded.length > 80) return null;
  if (
    /\d/.test(folded) &&
    /\d{1,2}\s*(ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik)/.test(
      folded
    )
  ) {
    return null;
  }
  if (matchesPhrase(folded, DECLINE_PHRASES)) return "decline";
  if (matchesPhrase(folded, POSTPONE_PHRASES)) return "postpone";
  return null;
}

export function istanbulDateKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function istanbulHour(date: Date) {
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return Number(hour);
}

export function shiftDateKey(key: string, days: number) {
  const [year, month, day] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(year || 1970, (month || 1) - 1, (day || 1) + days));
  return utc.toISOString().slice(0, 10);
}

/** İstanbul saatinde, verilen günden N gün sonraki saat. */
export function reminderAtHour(from: Date, daysLater: number, hour: number) {
  const key = shiftDateKey(istanbulDateKey(from), daysLater);
  const utcHour = hour - 3;
  const day = utcHour >= 0 ? key : shiftDateKey(key, -1);
  const hh = String(utcHour >= 0 ? utcHour : utcHour + 24).padStart(2, "0");
  return new Date(`${day}T${hh}:00:00.000Z`);
}

export function stayStillAhead(checkIn: string, now = new Date()) {
  return Boolean(checkIn) && checkIn > istanbulDateKey(now);
}

export function followUpFitsBeforeStay(checkIn: string, runAt: Date) {
  return Boolean(checkIn) && istanbulDateKey(runAt) < checkIn;
}

export function optionsFollowUpMessage(seed: string, stage: "first" | "week") {
  const list = stage === "week" ? WEEK_FOLLOW_UPS : FIRST_FOLLOW_UPS;
  const index =
    [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % list.length;
  return list[index] ?? list[0]!;
}

export function priceReadyMessage(label: string) {
  const place = label.trim() || "bölge";
  return `Talep etmiş olduğunuz ${place} için fiyat bilgisi verildi. Hangi tarihlerden konaklamak istersiniz?`;
}

export function seasonWatchStage(year: string) {
  return `season:${year}`;
}

export function seasonWatchYear(stage: string) {
  const match = /^season:(\d{4})$/.exec(stage.trim());
  return match?.[1] ?? "";
}

export function seasonPriceReadyMessage(place: string, year: string, question: string) {
  const where = place.trim() || "bölge";
  return `${where} için ${year} fiyatları girildi. ${question}`;
}
