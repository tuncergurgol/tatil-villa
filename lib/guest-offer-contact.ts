import { isImportedPlaceholderEmail } from "@/lib/booking-guest-contact";
import { chooseCustomerName } from "@/lib/customer-crm";
import { resolveMemberContactProfile } from "@/lib/member-profile";
import { normalizeStoredTurkishPhone } from "@/lib/phone-utils";
import { recognizeReturningGuest } from "@/lib/returning-guest";

export type GuestOfferContact = {
  fullName: string;
  email: string;
  phone: string;
};

function usableEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (!email.includes("@") || isImportedPlaceholderEmail(email)) return "";
  return email;
}

/**
 * Teklif linkindeki telefondan üye profil kartını, yoksa müşteri kaydını okur.
 * Hesap oturumu açılmaz; yalnızca rezervasyon formuna yazılacak iletişim gelir.
 */
export async function resolveGuestOfferContact(
  phoneTail: string
): Promise<GuestOfferContact | null> {
  const tail = phoneTail.replace(/\D/g, "").slice(-10);
  if (tail.length < 10) return null;

  const phone = `+90${tail}`;
  const match = await recognizeReturningGuest({ phone });
  let fullName = "";
  let email = "";
  let storedPhone = normalizeStoredTurkishPhone(phone) || phone;

  if (match) {
    fullName = chooseCustomerName("", match.fullName);
    email = usableEmail(match.email);
    if (match.phone?.trim()) {
      storedPhone = normalizeStoredTurkishPhone(match.phone) || match.phone.trim();
    }
    if (match.memberId) {
      const profile = await resolveMemberContactProfile(match.memberId);
      if (profile) {
        fullName = chooseCustomerName(fullName, profile.fullName);
        email = usableEmail(profile.email) || email;
        if (profile.phone?.trim()) {
          storedPhone =
            normalizeStoredTurkishPhone(profile.phone) || profile.phone.trim();
        }
      }
    }
  }

  if (!fullName && !email && !storedPhone) return null;
  return { fullName, email, phone: storedPhone };
}
