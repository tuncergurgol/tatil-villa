import {
  composeInstagramStoryCollage,
  composeInstagramStoryFrame,
} from "@/lib/instagram-story/compose";
import { resolveInstagramStorySite } from "@/lib/instagram-story/sites";
import {
  composeNarrationCaption,
  composeNarrationFrame,
} from "@/lib/instagram-story/reel-frame";
import {
  buildNarrationScenes,
  type NarrationFormat,
} from "@/lib/instagram-story/reel-script";
import { hostTalkClipPath } from "@/lib/instagram-story/host-assets";
import { synthesizeHostLine } from "@/lib/instagram-story/host-voice";
import { renderInstagramStoryVideo, renderNarratedVideo } from "@/lib/instagram-story/video";
import {
  getInstagramStoryCategory,
  getInstagramStoryRegion,
  getInstagramStoryVilla,
  readPublicAssetBuffer,
} from "@/lib/queries/instagram-story";
import {
  storyCanvasPixels,
  type InstagramStoryMode,
  type InstagramStorySlideResult,
  type InstagramStorySourcePayload,
  type StoryCanvasSize,
} from "@/lib/instagram-story/types";
import { slugifyTurkish } from "@/lib/tatildeyiz-next-data";

export const COLLAGE_IMAGES_PER_SLIDE = 4;

export type GenerateInstagramStoryInput = {
  mode?: InstagramStoryMode;
  villaId?: string;
  categoryId?: string;
  regionId?: string;
  imageUrls: string[];
  siteKey?: string;
  tagline?: string;
  meta?: string;
  location?: string;
  ctaLabel?: string;
  secondsPerSlide?: number;
  musicBuffer?: Buffer | null;
  musicExt?: string;
  musicVolume?: number;
  narration?: NarrationFormat;
  canvas?: StoryCanvasSize;
};

function assertOwnedImage(url: string, allowed: Set<string>) {
  if (!allowed.has(url)) {
    throw new Error("Seçilen görsel bu kaynağa ait değil");
  }
}

function chunkUrls(urls: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < urls.length; i += size) {
    chunks.push(urls.slice(i, i + size));
  }
  return chunks;
}

async function resolveSource(
  input: GenerateInstagramStoryInput
): Promise<InstagramStorySourcePayload> {
  const mode = input.mode ?? "villa";

  if (mode === "villa") {
    if (!input.villaId) throw new Error("Villa seçilmedi");
    const villa = await getInstagramStoryVilla(input.villaId);
    if (!villa) throw new Error("Villa bulunamadı");
    return villa;
  }

  if (mode === "category") {
    if (!input.categoryId) throw new Error("Kategori seçilmedi");
    const category = await getInstagramStoryCategory(input.categoryId);
    if (!category) throw new Error("Kategori bulunamadı");
    if (category.images.length === 0) {
      throw new Error("Bu kategoride görseli olan aktif tesis yok");
    }
    return category;
  }

  if (!input.regionId) throw new Error("Bölge seçilmedi");
  const region = await getInstagramStoryRegion(input.regionId);
  if (!region) throw new Error("Bölge bulunamadı");
  if (region.images.length === 0) {
    throw new Error("Bu bölgede görseli olan aktif tesis yok");
  }
  return region;
}

export async function generateInstagramStoryStills(
  input: GenerateInstagramStoryInput
): Promise<{
  title: string;
  villaName: string;
  slides: InstagramStorySlideResult[];
  frames: Buffer[];
}> {
  const [source, site] = await Promise.all([
    resolveSource(input),
    resolveInstagramStorySite(input.siteKey),
  ]);

  const imageUrls = input.imageUrls
    .map((url) => url.trim())
    .filter(Boolean)
    .slice(0, source.mode === "villa" ? 8 : 24);
  if (imageUrls.length === 0) {
    throw new Error("En az bir görsel seçin");
  }

  const allowed = new Set(source.images);
  for (const url of imageUrls) assertOwnedImage(url, allowed);

  const logoUrl = site.logoUrl || source.logoUrl;
  const logoBuffer = logoUrl ? await readPublicAssetBuffer(logoUrl) : null;
  const accentColor = site.accentColor || source.accentColor;
  const defaultCta = site.ctaLabel || source.defaultCta;
  const name = source.name;
  const location =
    (input.location ?? source.location).trim() || source.location;
  const meta = (input.meta ?? source.defaultMeta).trim() || source.defaultMeta;
  const tagline =
    (input.tagline ?? source.defaultTagline).trim() || source.defaultTagline;
  const ctaLabel = (input.ctaLabel ?? defaultCta).trim() || defaultCta;
  const slug = slugifyTurkish(name) || source.slug || "story";
  const { width, height } = storyCanvasPixels(input.canvas);

  const frames: Buffer[] = [];
  const slides: InstagramStorySlideResult[] = [];

  if (source.mode === "villa") {
    for (let i = 0; i < imageUrls.length; i += 1) {
      const photoBuffer = await readPublicAssetBuffer(imageUrls[i]!);
      if (!photoBuffer) {
        throw new Error(`Görsel okunamadı: ${imageUrls[i]}`);
      }

      const frame = await composeInstagramStoryFrame({
        photoBuffer,
        logoBuffer,
        name,
        location,
        meta,
        tagline,
        ctaLabel,
        accentColor,
        width,
        height,
      });

      frames.push(frame);
      slides.push({
        index: i,
        fileName: `${slug}-story-${String(i + 1).padStart(2, "0")}.jpg`,
        mimeType: "image/jpeg",
        base64: frame.toString("base64"),
        byteLength: frame.length,
      });
    }
  } else {
    const groups = chunkUrls(imageUrls, COLLAGE_IMAGES_PER_SLIDE);
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i]!;
      const photoBuffers: Buffer[] = [];
      for (const url of group) {
        const photoBuffer = await readPublicAssetBuffer(url);
        if (!photoBuffer) {
          throw new Error(`Görsel okunamadı: ${url}`);
        }
        photoBuffers.push(photoBuffer);
      }

      const frame = await composeInstagramStoryCollage({
        photoBuffers,
        logoBuffer,
        name,
        location,
        meta,
        tagline,
        ctaLabel,
        accentColor,
        width,
        height,
      });

      frames.push(frame);
      slides.push({
        index: i,
        fileName: `${slug}-kolaj-${String(i + 1).padStart(2, "0")}.jpg`,
        mimeType: "image/jpeg",
        base64: frame.toString("base64"),
        byteLength: frame.length,
      });
    }
  }

  return { title: name, villaName: name, slides, frames };
}

export async function generateInstagramStoryVideoBuffer(
  input: GenerateInstagramStoryInput
): Promise<{ fileName: string; buffer: Buffer; villaName: string }> {
  const { villaName, frames } = await generateInstagramStoryStills(input);
  const { width, height } = storyCanvasPixels(input.canvas);
  const buffer = await renderInstagramStoryVideo(frames, {
    secondsPerSlide: input.secondsPerSlide,
    musicBuffer: input.musicBuffer,
    musicExt: input.musicExt,
    musicVolume: input.musicVolume,
    width,
    height,
  });
  const slug = slugifyTurkish(villaName) || "story";
  const suffix =
    (input.mode ?? "villa") === "villa" ? "instagram-story" : "instagram-kolaj";
  return {
    villaName,
    buffer,
    fileName: `${slug}-${suffix}.mp4`,
  };
}

export async function generateHostNarratedVideoBuffer(
  input: GenerateInstagramStoryInput & {
    narration: NarrationFormat;
    sceneImageUrls?: string[];
    sceneLines?: Array<{ overlay: string; speech: string }>;
  }
): Promise<{ fileName: string; buffer: Buffer; villaName: string }> {
  if ((input.mode ?? "villa") !== "villa") {
    throw new Error("Host anlatımı yalnız tesis seçilince üretilir");
  }

  const [source, site] = await Promise.all([
    resolveSource(input),
    resolveInstagramStorySite(input.siteKey),
  ]);
  if (source.mode !== "villa") {
    throw new Error("Host anlatımı yalnız tesis seçilince üretilir");
  }

  const imageUrls = input.imageUrls
    .map((url) => url.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (imageUrls.length === 0) {
    throw new Error("En az bir görsel seçin");
  }
  const allowed = new Set(source.images);
  for (const url of imageUrls) assertOwnedImage(url, allowed);

  const location = (input.location ?? source.location).trim() || source.location;
  const canvas =
    input.canvas ?? (input.narration === "promo" ? "1920x1080" : "1080x1920");
  const { width, height } = storyCanvasPixels(canvas);
  const format: NarrationFormat = canvas === "1920x1080" ? "promo" : "reel";
  const builtScenes = buildNarrationScenes({
    format,
    name: source.name,
    location,
    guests: source.guests,
    bedrooms: source.bedrooms,
  });
  const scenes = builtScenes.map((scene, index) => {
    const line = input.sceneLines?.[index];
    if (!line) return scene;
    const overlay = line.overlay.trim();
    const speech = line.speech.trim();
    return {
      ...scene,
      overlay: overlay || scene.overlay,
      speech: speech || scene.speech,
    };
  });

  const logoUrl = site.logoUrl || source.logoUrl;
  const logoBuffer = logoUrl ? await readPublicAssetBuffer(logoUrl) : null;

  const frames: Buffer[] = [];
  const captions: Buffer[] = [];
  const voiceBuffers: Buffer[] = [];
  const talkClipPaths: Array<string | null> = [];
  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i]!;
    const chosen = input.sceneImageUrls?.[i]?.trim();
    const photoUrl =
      chosen && allowed.has(chosen) ? chosen : imageUrls[i % imageUrls.length]!;
    const photoBuffer = await readPublicAssetBuffer(photoUrl);
    if (!photoBuffer) throw new Error(`Görsel okunamadı: ${photoUrl}`);
    frames.push(
      await composeNarrationFrame({
        photoBuffer,
        logoBuffer,
        villaName: source.name,
        overlay: scene.overlay,
        width,
        height,
      })
    );
    captions.push(
      await composeNarrationCaption({
        villaName: source.name,
        overlay: scene.overlay,
        width,
        height,
      })
    );
    voiceBuffers.push(await synthesizeHostLine(scene.speech, format, i));
    talkClipPaths.push(await hostTalkClipPath(format, i, scene.speech));
  }

  const buffer = await renderNarratedVideo({
    frames,
    voiceBuffers,
    talkClipPaths,
    captionBuffers: captions,
    minDurations: scenes.map((scene) => scene.minSeconds),
    width,
    height,
    musicBuffer: input.musicBuffer,
    musicExt: input.musicExt,
    musicVolume: Math.min(0.16, (input.musicVolume ?? 0.2) * 0.35),
  });

  const slug = slugifyTurkish(source.name) || "villa";
  const suffix =
    canvas === "1920x1920"
      ? "host-kare"
      : canvas === "1920x1080"
        ? "host-tanitim"
        : "host-reels";
  return {
    villaName: source.name,
    buffer,
    fileName: `${slug}-${suffix}.mp4`,
  };
}
