export type PromoMusicTrack = {
  key: string;
  label: string;
};

/** Villa tanıtımında seçilebilen örnek müzikler. Dosyalar public/promo/muzikler içinde. */
export const PROMO_MUSIC_TRACKS: PromoMusicTrack[] = [
  { key: "sakin-yaz-akustik", label: "Sakin yaz akustik" },
];

export function isPromoMusicKey(value: string): boolean {
  return PROMO_MUSIC_TRACKS.some((track) => track.key === value);
}
