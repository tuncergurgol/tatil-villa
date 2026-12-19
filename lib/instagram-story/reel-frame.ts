import sharp, { type OverlayOptions } from "sharp";
import { resolveStoryFontPair } from "@/lib/instagram-story/fonts";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function truncate(text: string, maxChars: number): string {
  const value = text.trim();
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/** En alt katman: yalnız fotoğraf. Logo ve yazı burada değil, üst katmandadır. */
export async function composeNarrationFrame(input: {
  photoBuffer: Buffer;
  width: number;
  height: number;
}): Promise<Buffer> {
  const { width: W, height: H } = input;
  const portrait = H > W;
  const photo = await sharp(input.photoBuffer, { failOn: "none" })
    .rotate()
    .resize(W, H, { fit: "cover", position: "attention" })
    .modulate({ brightness: 1.02, saturation: 1.06 })
    .jpeg({ quality: 92 })
    .toBuffer();

  const svg = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#041016" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#041016" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${portrait ? 220 : 160}" fill="url(#topFade)"/>
</svg>`);

  return sharp(photo)
    .composite([{ input: svg, left: 0, top: 0 }])
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** Üst katman: logo ve yazı; fotoğraf ve Melisa'nın üstüne biner. */
export async function composeNarrationCaption(input: {
  logoBuffer: Buffer | null;
  villaName: string;
  overlay: string;
  width: number;
  height: number;
}): Promise<Buffer> {
  const { width: W, height: H } = input;
  const fonts = resolveStoryFontPair();
  const portrait = H > W;

  const plateW = portrait ? 520 : 460;
  const plateH = portrait ? 132 : 112;
  const plateX = portrait ? 36 : 48;
  const plateY = portrait ? 36 : 32;
  let logoLayer: OverlayOptions | null = null;
  if (input.logoBuffer && input.logoBuffer.length > 0) {
    const logoPng = await sharp(input.logoBuffer, { failOn: "none", density: 300 })
      .resize({ width: plateW - 48, height: plateH - 28, fit: "inside" })
      .png()
      .toBuffer();
    const meta = await sharp(logoPng).metadata();
    const logoW = meta.width ?? plateW - 48;
    const logoH = meta.height ?? plateH - 28;
    logoLayer = {
      input: logoPng,
      left: plateX + Math.round((plateW - logoW) / 2),
      top: plateY + Math.round((plateH - logoH) / 2),
    };
  }
  const logoPlate = logoLayer
    ? `<rect x="${plateX}" y="${plateY}" rx="28" width="${plateW}" height="${plateH}" fill="#ffffff" fill-opacity="0.96"/>`
    : "";
  const line = truncate(input.overlay, portrait ? 28 : 48);
  const fontSize = line.length > 22 ? (portrait ? 36 : 40) : portrait ? 44 : 48;
  const cardH = portrait ? 132 : 120;
  const cardY = H - (portrait ? 168 : 148);
  const cardX = portrait ? Math.round(W * 0.34) : 80;
  const cardW = W - cardX - (portrait ? 36 : 80);

  const svg = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <style>
      @font-face{font-family:'StorySans';src:${fonts.regularCss} format('truetype');}
      @font-face{font-family:'StorySansBold';src:${fonts.boldCss} format('truetype');}
    </style>
  </defs>
  ${logoPlate}
  <rect x="${cardX}" y="${cardY}" rx="28" width="${cardW}" height="${cardH}" fill="#0f172a" fill-opacity="0.82"/>
  <text x="${cardX + cardW / 2}" y="${cardY + (portrait ? 58 : 52)}" text-anchor="middle" font-family="StorySansBold" font-size="${fontSize}" fill="#ffffff">${escapeXml(line)}</text>
  <text x="${cardX + cardW / 2}" y="${cardY + cardH - 28}" text-anchor="middle" font-family="StorySans" font-size="${portrait ? 24 : 22}" fill="#fde68a">${escapeXml(truncate(input.villaName, 32))}</text>
</svg>`);

  return sharp({
    create: {
      width: W,
      height: H,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(logoLayer ? [{ input: svg, left: 0, top: 0 }, logoLayer] : [{ input: svg, left: 0, top: 0 }])
    .png()
    .toBuffer();
}
