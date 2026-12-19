import {
  buildE164Phone,
  parseStoredPhone,
} from "@/lib/phone-countries";

export function getTurkishPhoneLocalPart(phone: string): string {
  return parseStoredPhone(phone).national;
}

export function normalizeTurkishPhoneDigits(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 0) return "";

  let normalized = digits;
  if (normalized.startsWith("90") && normalized.length >= 12) {
    normalized = normalized.slice(2);
  }
  if (normalized.startsWith("0") && normalized.length === 11) {
    normalized = normalized.slice(1);
  }

  return normalized.slice(-10);
}

export function formatTurkishPhoneDisplay(value: string): string {
  const digits = normalizeTurkishPhoneDigits(value);
  if (digits.length !== 10) return value;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`;
}

/** E.164 (+90… / +49…); boşsa "" */
export function normalizeStoredTurkishPhone(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  const parsed = parseStoredPhone(trimmed);
  const unknownInternational =
    trimmed.startsWith("+") &&
    parsed.country.iso === "TR" &&
    !digits.startsWith("90");
  if (unknownInternational) return `+${digits}`;
  return buildE164Phone(parsed.country, parsed.national);
}

/** Ad soyad alanına yazılmış telefon. Harf içeren gerçek isim değildir. */
export function isPhoneNumberLabel(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const digits = trimmed.replace(/\D/g, "");
  const letters = trimmed.replace(/[\d\s+\-().]/g, "");
  return digits.length >= 8 && letters.length < 2;
}

/** Ad soyadındaki numarayı kayıtlı telefon biçimine çevirir. İsimse "". */
export function phoneLabelToStored(value: string): string {
  if (!isPhoneNumberLabel(value)) return "";
  return normalizeStoredTurkishPhone(value);
}

export function formatStoredTurkishPhoneDisplay(phone: string): string {
  if (!phone.trim()) return "-";

  const digits = phone.replace(/\D/g, "");
  const parsed = parseStoredPhone(phone);
  if (!parsed.national && !digits) return phone.trim();

  const unknownInternational =
    phone.trim().startsWith("+") &&
    parsed.country.iso === "TR" &&
    !digits.startsWith("90");
  if (unknownInternational) return `+${digits}`;

  if (parsed.country.iso === "TR" && parsed.national.length === 10) {
    const d = parsed.national;
    return `+90 (${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  }

  return `+${parsed.country.dial} ${parsed.national}`;
}

/** Boşluk, parantez ve tireli numara araması kayıtlı E.164 telefonla eşleşir. */
export function includesPhoneSearch(phone: string, query: string): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase("tr-TR");
  if (!normalizedQuery) return true;
  if (phone.trim().toLocaleLowerCase("tr-TR").includes(normalizedQuery)) return true;
  const queryDigits = query.replace(/\D/g, "");
  if (queryDigits.length < 6) return false;
  const phoneDigits = phone.replace(/\D/g, "");
  return phoneDigits.includes(queryDigits);
}

export function isValidStoredPhoneE164(phone: string): boolean {
  return /^\+[1-9]\d{7,14}$/.test(phone.trim());
}
