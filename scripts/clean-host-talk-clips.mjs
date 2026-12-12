#!/usr/bin/env node
/**
 * Melisa konuşma kliplerini (VP9 + alfa) temizler ve 1080x1920 canvas boyutuna çıkarır.
 *
 * - Yarı saydam kenardaki eski arka plan rengi, vücudun iç renginden doldurulur
 *   (açık/koyu hale kalmaz).
 * - Yumuşak maske sıkılaştırılır; dış bant atılır.
 * - Lanczos ile 2x büyütülür, hafif keskinleştirilir.
 *
 * Kullanım: node scripts/clean-host-talk-clips.mjs [kaynakKlasor] [hedefKlasor]
 * Varsayılan klasör: public/promo/host-a/talk (540x960 orijinaller üzerinde bir kez çalıştırılır)
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const SRC_DIR = process.argv[2] ?? "public/promo/host-a/talk";
const OUT_DIR = process.argv[3] ?? "public/promo/host-a/talk";
const OUT_W = 1080;
const OUT_H = 1920;
const CORE = 235;
const LOW = 100;
const HIGH = 240;
const ERODE = 1;
const HALO_TOP = 0.45;
const HAT_BAND = 0.075;
const FILL_RADIUS = 6;

function run(bin, args, { input, collect } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    const chunks = [];
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      if (collect) chunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`${bin} ${code}: ${stderr.slice(-800)}`));
      else resolve(Buffer.concat(chunks));
    });
    if (input) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

async function probe(file) {
  const out = await run(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file],
    { collect: true }
  );
  const [w, h] = out.toString("utf8").trim().split(",").map(Number);
  return { w, h };
}

function boxBlurH(src, dst, w, h, r) {
  const norm = 1 / (2 * r + 1);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x += 1) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x += 1) {
      dst[row + x] = acc * norm;
      const add = Math.min(w - 1, x + r + 1);
      const sub = Math.max(0, x - r);
      acc += src[row + add] - src[row + sub];
    }
  }
}

function boxBlurV(src, dst, w, h, r) {
  const norm = 1 / (2 * r + 1);
  for (let x = 0; x < w; x += 1) {
    let acc = 0;
    for (let y = -r; y <= r; y += 1) acc += src[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y += 1) {
      dst[y * w + x] = acc * norm;
      const add = Math.min(h - 1, y + r + 1);
      const sub = Math.max(0, y - r);
      acc += src[add * w + x] - src[sub * w + x];
    }
  }
}

function blur(plane, tmp, w, h, r, passes) {
  for (let i = 0; i < passes; i += 1) {
    boxBlurH(plane, tmp, w, h, r);
    boxBlurV(tmp, plane, w, h, r);
  }
}

function erodeAlpha(frame, w, h, r, out, tmp) {
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let v = 255;
      for (let k = -r; k <= r; k += 1) {
        const xx = Math.min(w - 1, Math.max(0, x + k));
        const a = frame[(y * w + xx) * 4 + 3];
        if (a < v) v = a;
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let v = 255;
      for (let k = -r; k <= r; k += 1) {
        const yy = Math.min(h - 1, Math.max(0, y + k));
        const a = tmp[yy * w + x];
        if (a < v) v = a;
      }
      out[y * w + x] = v;
    }
  }
}

/**
 * Saç çevresinde maskeye opak girmiş gri-yeşil arka plan; saç/ten/şapka sıcak tondadır.
 * Gözlük/visor bandına dokunulmaz; orada orijinal kenar zaten temizdir.
 */
function isSkyHalo(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return (r + g + b) / 3 > 55 && g >= r - 3 && b <= g + 14 && max - min < 60;
}

function dropSkyHalo(frame, w, h, near, tmp) {
  const n = w * h;
  for (let i = 0; i < n; i += 1) near[i] = frame[i * 4 + 3] >= CORE ? 1 : 0;
  blur(near, tmp, w, h, 10, 2);
  const limit = Math.round(h * HALO_TOP);
  let headTop = 0;
  while (headTop < limit) {
    let opaque = false;
    for (let x = 0; x < w && !opaque; x += 1) opaque = frame[(headTop * w + x) * 4 + 3] >= CORE;
    if (opaque) break;
    headTop += 1;
  }
  const keepUntil = headTop + Math.round(h * HAT_BAND);
  // Yalnız dış saydam alandan ulaşılabilen hale silinir; gözlük camı gibi iç griler kalır.
  const queue = new Int32Array(w * limit);
  const seen = new Uint8Array(w * limit);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < w * limit; i += 1) {
    if (frame[i * 4 + 3] < 128) {
      seen[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i - x) / w;
    const next = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < limit - 1 ? i + w : -1];
    for (const j of next) {
      if (j < 0 || seen[j]) continue;
      if (j < keepUntil * w) continue;
      seen[j] = 1;
      if (near[j] > 0.995) continue;
      const o = j * 4;
      if (!isSkyHalo(frame[o], frame[o + 1], frame[o + 2])) continue;
      frame[o + 3] = 0;
      queue[tail++] = j;
    }
  }
  return keepUntil;
}

function cleanFrame(frame, w, h, planes) {
  const n = w * h;
  const { m, cr, cg, cb, tmp, eroded, deep } = planes;
  const bandEnd = dropSkyHalo(frame, w, h, m, tmp) * w;
  for (let i = 0; i < n; i += 1) m[i] = frame[i * 4 + 3];
  blur(m, tmp, w, h, 1, 2);
  for (let i = 0; i < n; i += 1) frame[i * 4 + 3] = Math.round(m[i]);
  erodeAlpha(frame, w, h, ERODE, eroded, tmp);
  erodeAlpha(frame, w, h, ERODE + 2, deep, tmp);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    const core = deep[i] >= CORE ? 1 : 0;
    m[i] = core;
    cr[i] = frame[o] * core;
    cg[i] = frame[o + 1] * core;
    cb[i] = frame[o + 2] * core;
  }
  for (const plane of [m, cr, cg, cb]) blur(plane, tmp, w, h, FILL_RADIUS, 2);

  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    frame[o + 3] = eroded[i];
    const a = eroded[i];
    if (deep[i] < CORE && !(i < bandEnd && a > 0)) {
      const weight = m[i];
      if (weight > 1e-4) {
        frame[o] = Math.min(255, cr[i] / weight);
        frame[o + 1] = Math.min(255, cg[i] / weight);
        frame[o + 2] = Math.min(255, cb[i] / weight);
      }
    }
    const t = (a - LOW) / (HIGH - LOW);
    const s = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    frame[o + 3] = Math.round(s * 255);
  }

  // Tamamen saydam bölgede renk taşmasın diye en yakın kenar rengini yay.
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = 0; i < n; i += 1) {
      const o = i * 4;
      const has = frame[o + 3] > 0 || frame[o] + frame[o + 1] + frame[o + 2] > 0 ? 1 : 0;
      m[i] = has;
      cr[i] = frame[o] * has;
      cg[i] = frame[o + 1] * has;
      cb[i] = frame[o + 2] * has;
    }
    for (const plane of [m, cr, cg, cb]) blur(plane, tmp, w, h, 8, 1);
    for (let i = 0; i < n; i += 1) {
      const o = i * 4;
      if (frame[o + 3] > 0 || frame[o] + frame[o + 1] + frame[o + 2] > 0) continue;
      const weight = m[i];
      if (weight > 1e-4) {
        frame[o] = Math.min(255, cr[i] / weight);
        frame[o + 1] = Math.min(255, cg[i] / weight);
        frame[o + 2] = Math.min(255, cb[i] / weight);
      }
    }
  }
}

async function cleanClip(name) {
  const src = path.join(SRC_DIR, name);
  const out = path.join(OUT_DIR, name);
  const { w, h } = await probe(src);
  const raw = await run(
    "ffmpeg",
    ["-v", "error", "-c:v", "libvpx-vp9", "-i", src, "-an", "-vf", "format=rgba", "-f", "rawvideo", "-"],
    { collect: true }
  );
  const frameSize = w * h * 4;
  const count = Math.floor(raw.length / frameSize);
  const planes = {
    m: new Float32Array(w * h),
    cr: new Float32Array(w * h),
    cg: new Float32Array(w * h),
    cb: new Float32Array(w * h),
    tmp: new Float32Array(w * h),
    eroded: new Uint8Array(w * h),
    deep: new Uint8Array(w * h),
  };
  for (let f = 0; f < count; f += 1) {
    cleanFrame(raw.subarray(f * frameSize, (f + 1) * frameSize), w, h, planes);
  }
  const tmpOut = `${out}.tmp.webm`;
  await run(
    "ffmpeg",
    [
      "-v", "error", "-y",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-r", "12", "-i", "-",
      "-vf", `scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuva420p,unsharp=5:5:0.35:5:5:0`,
      "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "20", "-b:v", "0",
      "-deadline", "good", "-cpu-used", "2", "-row-mt", "1", "-auto-alt-ref", "0",
      "-metadata:s:v:0", "alpha_mode=1",
      tmpOut,
    ],
    { input: raw.subarray(0, count * frameSize) }
  );
  const { rename } = await import("node:fs/promises");
  await rename(tmpOut, out);
  console.log(`${name}: ${count} kare ${w}x${h} -> ${OUT_W}x${OUT_H}`);
}

await mkdir(OUT_DIR, { recursive: true });
const only = process.argv[4];
for (let i = 1; i <= 5; i += 1) {
  const name = `reel-${String(i).padStart(2, "0")}.webm`;
  if (only && only !== name) continue;
  await cleanClip(name);
}
