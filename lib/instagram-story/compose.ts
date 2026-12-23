import sharp from "sharp";
import type { OverlayOptions } from "sharp";
import { resolveStoryFontPair } from "@/lib/instagram-story/fonts";
import {
  INSTAGRAM_STORY_HEIGHT,
  INSTAGRAM_STORY_WIDTH,
  type InstagramStoryCollageComposeInput,
  type InstagramStoryComposeInput,
} from "@/lib/instagram-story/types";

const GAP = 10;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function normalizeHex(color: string | undefined): string {
  const value = (color ?? "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
  return "#0d9488";
}

function estimateTextWidth(text: string, fontSize: number): number {
  return Math.ceil(text.length * fontSize * 0.58);
}

function truncateDisplay(text: string, maxChars: number): string {
  const value = text.trim();
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

type Slot = { left: number; top: number; width: number; height: number };

function collageSlots(count: number, W: number, H: number): Slot[] {
  const n = Math.max(1, Math.min(6, count));
  if (n === 1) return [{ left: 0, top: 0, width: W, height: H }];
  if (n === 2) {
    const w = Math.floor((W - GAP) / 2);
    return [
      { left: 0, top: 0, width: w, height: H },
      { left: w + GAP, top: 0, width: W - w - GAP, height: H },
    ];
  }
  if (n === 3) {
    const topH = Math.floor(H * 0.58);
    const bottomH = H - topH - GAP;
    const w = Math.floor((W - GAP) / 2);
    return [
      { left: 0, top: 0, width: W, height: topH },
      { left: 0, top: topH + GAP, width: w, height: bottomH },
      { left: w + GAP, top: topH + GAP, width: W - w - GAP, height: bottomH },
    ];
  }
  if (n === 4) {
    const w = Math.floor((W - GAP) / 2);
    const h = Math.floor((H - GAP) / 2);
    return [
      { left: 0, top: 0, width: w, height: h },
      { left: w + GAP, top: 0, width: W - w - GAP, height: h },
      { left: 0, top: h + GAP, width: w, height: H - h - GAP },
      { left: w + GAP, top: h + GAP, width: W - w - GAP, height: H - h - GAP },
    ];
  }
  if (n === 5) {
    const topH = Math.floor((H - GAP) / 2);
    const bottomH = H - topH - GAP;
    const topW = Math.floor((W - GAP) / 2);
    const bottomW = Math.floor((W - 2 * GAP) / 3);
    return [
      { left: 0, top: 0, width: topW, height: topH },
      { left: topW + GAP, top: 0, width: W - topW - GAP, height: topH },
      { left: 0, top: topH + GAP, width: bottomW, height: bottomH },
      {
        left: bottomW + GAP,
        top: topH + GAP,
        width: bottomW,
        height: bottomH,
      },
      {
        left: 2 * (bottomW + GAP),
        top: topH + GAP,
        width: W - 2 * (bottomW + GAP),
        height: bottomH,
      },
    ];
  }
  const w = Math.floor((W - GAP) / 2);
  const h = Math.floor((H - 2 * GAP) / 3);
  const slots: Slot[] = [];
  for (let row = 0; row < 3; row += 1) {
    const top = row * (h + GAP);
    const height = row === 2 ? H - top : h;
    slots.push({ left: 0, top, width: w, height });
    slots.push({
      left: w + GAP,
      top,
      width: W - w - GAP,
      height,
    });
  }
  return slots;
}

async function prepareTile(
  photoBuffer: Buffer,
  width: number,
  height: number
): Promise<Buffer> {
  return sharp(photoBuffer, { failOn: "none" })
    .rotate()
    .resize(width, height, { fit: "cover", position: "attention" })
    .modulate({ brightness: 1.02, saturation: 1.08 })
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

async function buildCollageCanvas(
  photoBuffers: Buffer[],
  width = INSTAGRAM_STORY_WIDTH,
  height = INSTAGRAM_STORY_HEIGHT
): Promise<Buffer> {
  const W = width;
  const H = height;
  const buffers = photoBuffers.slice(0, 6);
  if (buffers.length === 0) {
    throw new Error("Kolaj için en az bir görsel gerekli");
  }
  if (buffers.length === 1) {
    return prepareTile(buffers[0]!, W, H);
  }

  const slots = collageSlots(buffers.length, W, H);
  const composites: OverlayOptions[] = [];
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!;
    const tile = await prepareTile(buffers[i]!, slot.width, slot.height);
    composites.push({ input: tile, left: slot.left, top: slot.top });
  }

  return sharp({
    create: {
      width: W,
      height: H,
      channels: 3,
      background: { r: 4, g: 16, b: 22 },
    },
  })
    .composite(composites)
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

async function applyStoryBranding(
  photoBuf: Buffer,
  input: {
    logoBuffer: Buffer | null;
    name: string;
    location: string;
    meta: string;
    tagline: string;
    ctaLabel: string;
    accentColor?: string;
    width?: number;
    height?: number;
  }
): Promise<Buffer> {
  const fonts = resolveStoryFontPair();
  const accent = normalizeHex(input.accentColor);
  const W = input.width ?? INSTAGRAM_STORY_WIDTH;
  const H = input.height ?? INSTAGRAM_STORY_HEIGHT;
  const landscape = W > H;
  const scale = landscape ? H / 1080 : W / INSTAGRAM_STORY_WIDTH;
  const pad = Math.round((landscape ? 64 : 90) * (landscape ? 1 : scale));
  const topFade = landscape ? Math.round(H * 0.22) : Math.round(H * 0.224);
  const bottomFade = landscape ? Math.round(H * 0.42) : Math.round(H * 0.385);
  const bottomY = H - bottomFade;

  let logoComposite: { input: Buffer; left: number; top: number } | null =
    null;
  const logoTargetW = Math.round((landscape ? 280 : 420) * (landscape ? 1 : scale));
  const plateW = Math.round(logoTargetW + 40);
  const plateH = Math.round((landscape ? 96 : 150) * (landscape ? 1 : scale));
  const plateX = pad - 20;
  const plateY = landscape ? 36 : Math.round(86 * scale);

  if (input.logoBuffer && input.logoBuffer.length > 0) {
    const logoPng = await sharp(input.logoBuffer, {
      failOn: "none",
      density: 400,
    })
      .resize({ width: logoTargetW, withoutEnlargement: false })
      .png()
      .toBuffer();
    const logoMeta = await sharp(logoPng).metadata();
    const logoW = logoMeta.width ?? logoTargetW;
    const logoH = logoMeta.height ?? Math.round(logoTargetW * 0.4);
    logoComposite = {
      input: logoPng,
      left: plateX + Math.round((plateW - logoW) / 2),
      top: plateY + Math.round((plateH - logoH) / 2),
    };
  }

  const ctaText = input.ctaLabel.trim() || "tatildeyiz.com.tr";
  const tagSize = Math.round(28 * scale);
  const locSize = Math.round((landscape ? 28 : 32) * scale);
  const metaSize = Math.round(26 * scale);
  const ctaSize = Math.round(28 * scale);
  const ctaWidth = Math.min(
    Math.round(W * 0.72),
    Math.max(Math.round(280 * scale), estimateTextWidth(ctaText, ctaSize) + 80)
  );
  const displayName = truncateDisplay(input.name, landscape ? 34 : 28);
  const nameFontSize = Math.round((displayName.length > 22 ? 52 : 64) * (landscape ? 0.72 : scale));
  const textX = pad;
  const tagY = landscape ? bottomY + Math.round(bottomFade * 0.28) : Math.round(H * 0.771);
  const nameY = tagY + Math.round(nameFontSize * 1.35);
  const locY = nameY + Math.round(locSize * 2);
  const metaRectY = locY + Math.round(locSize * 0.7);
  const metaTextY = metaRectY + Math.round(metaSize * 1.35);
  const ctaY = metaRectY + Math.round(72 * scale);
  const ctaTextY = ctaY + Math.round(46 * scale);

  const overlay = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <style>
      @font-face{font-family:'StorySans';src:${fonts.regularCss} format('truetype');}
      @font-face{font-family:'StorySansBold';src:${fonts.boldCss} format('truetype');}
    </style>
    <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#041016" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#041016" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#041016" stop-opacity="0"/>
      <stop offset="38%" stop-color="#041016" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#041016" stop-opacity="0.88"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${topFade}" fill="url(#topFade)"/>
  <rect y="${bottomY}" width="${W}" height="${bottomFade}" fill="url(#bottomFade)"/>
  ${
    logoComposite
      ? `<rect x="${plateX}" y="${plateY}" rx="28" ry="28" width="${plateW}" height="${plateH}" fill="#ffffff" fill-opacity="0.94"/>`
      : ""
  }
  <text x="${textX}" y="${tagY}" font-family="StorySans" font-size="${tagSize}" letter-spacing="3.2" fill="#f8fafc">${escapeXml(input.tagline.toUpperCase())}</text>
  <text x="${textX}" y="${nameY}" font-family="StorySansBold" font-size="${nameFontSize}" fill="#ffffff">${escapeXml(displayName)}</text>
  <text x="${textX}" y="${locY}" font-family="StorySans" font-size="${locSize}" fill="#e2e8f0">${escapeXml(truncateDisplay(input.location, 42))}</text>
  <rect x="${textX}" y="${metaRectY}" rx="22" ry="22" width="${Math.min(Math.round(W * 0.62), 760)}" height="${Math.round(56 * scale)}" fill="#ffffff" fill-opacity="0.16"/>
  <text x="${textX + 28}" y="${metaTextY}" font-family="StorySans" font-size="${metaSize}" fill="#ffffff">${escapeXml(truncateDisplay(input.meta, 44))}</text>
  <rect x="${textX}" y="${ctaY}" rx="32" ry="32" width="${ctaWidth}" height="${Math.round(72 * scale)}" fill="${accent}"/>
  <text x="${textX + 42}" y="${ctaTextY}" font-family="StorySansBold" font-size="${ctaSize}" fill="#ffffff">${escapeXml(ctaText)}</text>
</svg>`);

  const layers: OverlayOptions[] = [{ input: overlay, left: 0, top: 0 }];
  if (logoComposite) layers.push(logoComposite);

  return sharp(photoBuf)
    .composite(layers)
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

export async function composeInstagramStoryFrame(
  input: InstagramStoryComposeInput
): Promise<Buffer> {
  const width = input.width ?? INSTAGRAM_STORY_WIDTH;
  const height = input.height ?? INSTAGRAM_STORY_HEIGHT;
  const photoBuf = await prepareTile(input.photoBuffer, width, height);
  return applyStoryBranding(photoBuf, { ...input, width, height });
}

export async function composeInstagramStoryCollage(
  input: InstagramStoryCollageComposeInput
): Promise<Buffer> {
  const width = input.width ?? INSTAGRAM_STORY_WIDTH;
  const height = input.height ?? INSTAGRAM_STORY_HEIGHT;
  const canvas = await buildCollageCanvas(input.photoBuffers, width, height);
  return applyStoryBranding(canvas, { ...input, width, height });
}
