/** Takvim/fiyat aktarımında kaynak sayfada yayınlanmış fiyat olmadığında. */
export const EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE = "FİYAT BİLGİSİ YOK";

export class ExternalVillaNoPriceInfoError extends Error {
  constructor() {
    super(EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE);
    this.name = "ExternalVillaNoPriceInfoError";
  }
}

export function isExternalVillaNoPriceInfoError(
  error: unknown
): error is ExternalVillaNoPriceInfoError {
  return (
    error instanceof ExternalVillaNoPriceInfoError ||
    (error instanceof Error &&
      error.message.trim() === EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE)
  );
}

function foldTr(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR");
}

export function messageIsExternalVillaNoPriceInfo(message: string): boolean {
  return (
    foldTr(message) === foldTr(EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE)
  );
}

export function reportTextMentionsNoPriceInfo(text: string): boolean {
  return foldTr(text).includes(foldTr(EXTERNAL_VILLA_NO_PRICE_INFO_MESSAGE));
}

/** Kaynak sitenin yayınlanmış fiyatı olmadığını söyleyen API/HTML metinleri. */
export function warningDeclaresNoPublishedPrice(text: string): boolean {
  const folded = foldTr(text);
  return (
    folded.includes("herhangi bir fiyat bilgisi bulunamad") ||
    folded.includes("fiyat bilgisi şu anda görüntülenemiyor") ||
    folded.includes("fiyat periyodu yok") ||
    folded.includes("fiyat tablosu ve müsaitlik boş")
  );
}