import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { buildNarrationScenes, type NarrationFormat } from "@/lib/instagram-story/reel-script";
import { isPromoMusicKey } from "@/lib/instagram-story/promo-music";

const PORTRAITS = ["ref-05.jpg", "ref-08.jpg", "ref-15.jpg", "ref-22.jpg", "ref-25.jpg"];

function publicFile(...parts: string[]): string {
  return path.join(process.cwd(), "public", ...parts);
}

export async function readHostPortrait(sceneIndex: number): Promise<Buffer | null> {
  const file = PORTRAITS[sceneIndex % PORTRAITS.length]!;
  const filePath = publicFile("promo", "host-a", file);
  try {
    await access(filePath);
    return await readFile(filePath);
  } catch {
    return null;
  }
}

export async function readPromoMusic(key: string): Promise<Buffer | null> {
  if (!isPromoMusicKey(key)) return null;
  const filePath = publicFile("promo", "muzikler", `${key}.mp3`);
  try {
    await access(filePath);
    return await readFile(filePath);
  } catch {
    return null;
  }
}

/**
 * Bungalov Masal cümleleri, Bizim Kız'ın kendi okumasıyla durur.
 * Dosya yoksa null döner; o zaman canlı yedek ses kullanılır.
 */
/** Konuşan ağız klibi varsa yolu döner. Dosya yoksa video sabit kareyle devam eder. */
export async function hostTalkClipPath(
  format: NarrationFormat,
  sceneIndex: number,
  speech: string
): Promise<string | null> {
  const scenes = buildNarrationScenes({
    format,
    name: "Bungalov Masal",
    location: "Fethiye",
    guests: 2,
    bedrooms: 1,
  });
  const expected = scenes[sceneIndex]?.speech;
  if (!expected || expected !== speech) return null;
  const id = String(sceneIndex + 1).padStart(2, "0");
  const filePath = publicFile("promo", "host-a", "talk", `${format}-${id}.webm`);
  try {
    await access(filePath);
    return filePath;
  } catch {
    return null;
  }
}

export async function readHostVoiceTake(
  format: NarrationFormat,
  sceneIndex: number,
  speech: string
): Promise<Buffer | null> {
  const scenes = buildNarrationScenes({
    format,
    name: "Bungalov Masal",
    location: "Fethiye",
    guests: 2,
    bedrooms: 1,
  });
  const expected = scenes[sceneIndex]?.speech;
  if (!expected || expected !== speech) return null;
  const id = String(sceneIndex + 1).padStart(2, "0");
  const filePath = publicFile("promo", "host-a", "voice", `${format}-${id}.mp3`);
  try {
    await access(filePath);
    return await readFile(filePath);
  } catch {
    return null;
  }
}
