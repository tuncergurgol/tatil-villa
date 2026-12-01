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

export async function composeNarrationFrame(input: {
  photoBuffer: Buffer;
  logoBuffer: Buffer | null;
  hostBuffer?: Buffer | null;
  villaName: string;
  overlay: string;
  width: number;
  height: number;
}): Promise<Buffer> {
  const { width: W, height: H } = input;
  const fonts = resolveStoryFontPair();
  const portrait = H > W;
  const photo = await sharp(input.photoBuffer, { failOn: "none" })
    .rotate()
    .resize(W, H, { fit: "cover", position: "attention" })
    .modulate({ brightness: 1.02, saturation: 1.06 })
    .jpeg({ quality: 92 })
    .toBuffer();

  let logoLayer: { input: Buffer; left: number; top: number } | null = null;
  const plateW = portrait ? 520 : 460;
  const plateH = portrait ? 132 : 112;
  const plateX = portrait ? 36 : 48;
  const plateY = portrait ? 36 : 32;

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

  const line = truncate(input.overlay, portrait ? 42 : 48);
  const fontSize = line.length > 34 ? (portrait ? 42 : 40) : portrait ? 52 : 48;
  const cardH = portrait ? 168 : 132;
  const cardY = H - (portrait ? 250 : 168);
  const cardX = portrait ? 48 : 80;
  const cardW = W - cardX * 2;

  const svg = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <style>
      @font-face{font-family:'StorySans';src:${fonts.regularCss} format('truetype');}
      @font-face{font-family:'StorySansBold';src:${fonts.boldCss} format('truetype');}
    </style>
    <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#041016" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#041016" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#041016" stop-opacity="0"/>
      <stop offset="100%" stop-color="#041016" stop-opacity="0.72"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${portrait ? 280 : 200}" fill="url(#topFade)"/>
  <rect y="${H - (portrait ? 520 : 320)}" width="${W}" height="${portrait ? 520 : 320}" fill="url(#bottomFade)"/>
  ${
    logoLayer
      ? `<rect x="${plateX}" y="${plateY}" rx="28" width="${plateW}" height="${plateH}" fill="#ffffff" fill-opacity="0.96"/>`
      : ""
  }
  <rect x="${cardX}" y="${cardY}" rx="32" width="${cardW}" height="${cardH}" fill="#0f172a" fill-opacity="0.78"/>
  <text x="${W / 2}" y="${cardY + (portrait ? 78 : 62)}" text-anchor="middle" font-family="StorySansBold" font-size="${fontSize}" fill="#ffffff">${escapeXml(line)}</text>
  <text x="${W / 2}" y="${cardY + cardH - (portrait ? 28 : 24)}" text-anchor="middle" font-family="StorySans" font-size="${portrait ? 28 : 24}" fill="#fde68a">${escapeXml(truncate(input.villaName, 36))}</text>
</svg>`);

  const hostW = portrait ? 400 : 320;
  const hostH = portrait ? 532 : 426;
  const hostX = portrait ? 48 : W - hostW - 64;
  const hostY = portrait ? 210 : 168;
  let hostLayer: { input: Buffer; left: number; top: number } | null = null;
  if (input.hostBuffer && input.hostBuffer.length > 0) {
    const radius = 36;
    const card = await sharp(input.hostBuffer, { failOn: "none" })
      .rotate()
      .resize(hostW, hostH, { fit: "cover", position: "attention" })
      .png()
      .toBuffer();
    const mask = Buffer.from(
      `<svg width="${hostW}" height="${hostH}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${hostW}" height="${hostH}" rx="${radius}" ry="${radius}" fill="#ffffff"/></svg>`
    );
    const rounded = await sharp(card)
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer();
    hostLayer = { input: rounded, left: hostX, top: hostY };
  }

  const hostPlate = hostLayer
    ? `<rect x="${hostX - 8}" y="${hostY - 8}" rx="44" width="${hostW + 16}" height="${hostH + 16}" fill="#ffffff"/>`
    : "";
  const svgWithHost = Buffer.from(
    svg.toString("utf8").replace("</svg>", `${hostPlate}</svg>`)
  );

  const layers: OverlayOptions[] = [{ input: svgWithHost, left: 0, top: 0 }];
  if (logoLayer) layers.push(logoLayer);
  if (hostLayer) layers.push(hostLayer);
  return sharp(photo).composite(layers).jpeg({ quality: 92 }).toBuffer();
}
