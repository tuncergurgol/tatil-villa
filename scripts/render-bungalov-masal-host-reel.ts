/**
 * Bungalov Masal host reel (9:16) — stüdyo API yerine tek seferlik yerel/sunucu üretim.
 * Çıktı: assets/promo-bungalov-masal/bungalov-masal-host-reels.mp4
 *
 * node --env-file=.env ./node_modules/tsx/dist/cli.mjs scripts/render-bungalov-masal-host-reel.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { generateHostNarratedVideoBuffer } from "@/lib/instagram-story/generate";
import { readPromoMusic } from "@/lib/instagram-story/host-assets";
import { getVillaGalleryImages } from "@/lib/villa-gallery";

const OUT_DIR = path.join(process.cwd(), "assets", "promo-bungalov-masal");
const MUSIC_KEY = "sakin-yaz-akustik";

async function main() {
  const villa = await prisma.villa.findFirst({
    where: { slug: "bungalov-masal", active: true },
    select: {
      id: true,
      name: true,
      location: true,
      guests: true,
      bedrooms: true,
      image: true,
      images: true,
      region: {
        select: {
          name: true,
          level: true,
          parent: {
            select: {
              name: true,
              level: true,
              parent: { select: { name: true, level: true } },
            },
          },
        },
      },
    },
  });
  if (!villa) throw new Error("Bungalov Masal villasinda bulunamadi");

  const imageUrls = getVillaGalleryImages(villa).slice(0, 8);
  if (imageUrls.length < 3) throw new Error("Yeterli galeri gorseli yok");

  const musicBuffer = await readPromoMusic(MUSIC_KEY);
  const location =
    villa.region?.parent?.name && villa.region.name
      ? `${villa.region.parent.name} · ${villa.region.name}`
      : villa.location || "Fethiye";

  console.log("villa", villa.id, imageUrls.length, "gorsel");
  const result = await generateHostNarratedVideoBuffer({
    mode: "villa",
    villaId: villa.id,
    imageUrls,
    siteKey: "tatildeyiz",
    location,
    narration: "reel",
    canvas: "1080x1920",
    musicBuffer,
    musicExt: ".mp3",
    musicVolume: 0.2,
  });

  await mkdir(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, result.fileName);
  await writeFile(outPath, result.buffer);
  console.log("yazildi", outPath, result.buffer.length);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});