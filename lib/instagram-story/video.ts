import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import {
  livingPhotoGraph,
  livingPhotoMaps,
  livingPhotoMaskGraph,
} from "@/lib/instagram-story/living-photo";
import {
  INSTAGRAM_STORY_HEIGHT,
  INSTAGRAM_STORY_WIDTH,
} from "@/lib/instagram-story/types";

function resolveFfmpegPath(): string {
  if (typeof ffmpegStatic === "string" && ffmpegStatic.length > 0) {
    return ffmpegStatic;
  }
  return "ffmpeg";
}

function runFfmpeg(args: string[]): Promise<void> {
  const bin = resolveFfmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      reject(
        new Error(
          `ffmpeg başlatılamadı (${bin}): ${error.message}. ffmpeg-static kurulumunu kontrol edin.`
        )
      );
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `ffmpeg hata kodu ${code}: ${stderr.slice(-1500) || "bilinmeyen hata"}`
        )
      );
    });
  });
}

async function renderSlideClip(options: {
  slidePath: string;
  outPath: string;
  seconds: number;
  fps: number;
  zoomIn: boolean;
  width: number;
  height: number;
}): Promise<void> {
  const frames = Math.round(options.seconds * options.fps);
  const zoomExpr = options.zoomIn
    ? "min(1+0.0015*on,1.1)"
    : "if(eq(on,1),1.1,max(1.1-0.0015*on,1))";

  await runFfmpeg([
    "-y",
    "-loop",
    "1",
    "-i",
    options.slidePath,
    "-vf",
    `scale=${options.width}:${options.height}:force_original_aspect_ratio=increase,crop=${options.width}:${options.height},zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${options.width}x${options.height}:fps=${options.fps},format=yuv420p`,
    "-t",
    String(options.seconds),
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "26",
    "-pix_fmt",
    "yuv420p",
    "-an",
    options.outPath,
  ]);
}

async function muxMusicOntoVideo(options: {
  videoPath: string;
  musicPath: string;
  outPath: string;
  durationSec: number;
  volume: number;
}): Promise<void> {
  const volume = Math.min(1, Math.max(0.05, options.volume));
  const fadeOutStart = Math.max(0.5, options.durationSec - 2);
  const audioFilter = `[1:a]volume=${volume.toFixed(3)},afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=2[a]`;

  await runFfmpeg([
    "-y",
    "-i",
    options.videoPath,
    "-stream_loop",
    "-1",
    "-i",
    options.musicPath,
    "-filter_complex",
    audioFilter,
    "-map",
    "0:v:0",
    "-map",
    "[a]",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-shortest",
    "-movflags",
    "+faststart",
    options.outPath,
  ]);
}

export type RenderInstagramStoryVideoOptions = {
  secondsPerSlide?: number;
  fps?: number;
  musicBuffer?: Buffer | null;
  musicExt?: string;
  musicVolume?: number;
  width?: number;
  height?: number;
};

/**
 * Instagram Story (9:16) MP4.
 * Slaytlar sırayla encode edilir, sonra concat; isteğe bağlı müzik eklenir.
 */
export async function renderInstagramStoryVideo(
  frames: Buffer[],
  options?: RenderInstagramStoryVideoOptions
): Promise<Buffer> {
  if (frames.length === 0) {
    throw new Error("Video için en az bir kare gerekli");
  }

  const secondsPerSlide = Math.min(
    6,
    Math.max(2, options?.secondsPerSlide ?? 3)
  );
  const fps = options?.fps ?? 24;
  const width = options?.width ?? INSTAGRAM_STORY_WIDTH;
  const height = options?.height ?? INSTAGRAM_STORY_HEIGHT;
  const workDir = await mkdtemp(path.join(tmpdir(), "ig-story-"));

  try {
    const clipPaths: string[] = [];

    for (let i = 0; i < frames.length; i += 1) {
      const slidePath = path.join(
        workDir,
        `slide-${String(i).padStart(3, "0")}.jpg`
      );
      const clipPath = path.join(
        workDir,
        `clip-${String(i).padStart(3, "0")}.mp4`
      );
      await writeFile(slidePath, frames[i]!);
      await renderSlideClip({
        slidePath,
        outPath: clipPath,
        seconds: secondsPerSlide,
        fps,
        zoomIn: i % 2 === 0,
        width,
        height,
      });
      clipPaths.push(clipPath);
    }

    const silentPath = path.join(workDir, "silent.mp4");

    if (clipPaths.length === 1) {
      await writeFile(silentPath, await readFile(clipPaths[0]!));
    } else {
      const listPath = path.join(workDir, "concat.txt");
      const listBody = clipPaths
        .map((clip) => `file '${clip.replace(/\\/g, "/")}'`)
        .join("\n");
      await writeFile(listPath, listBody, "utf8");

      await runFfmpeg([
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listPath,
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        silentPath,
      ]);
    }

    const musicBuffer = options?.musicBuffer;
    if (!musicBuffer || musicBuffer.length === 0) {
      return readFile(silentPath);
    }

    const ext = (options.musicExt || ".mp3").toLowerCase();
    const safeExt = [".mp3", ".m4a", ".aac", ".wav", ".ogg"].includes(ext)
      ? ext
      : ".mp3";
    const musicPath = path.join(workDir, `music${safeExt}`);
    const withMusicPath = path.join(workDir, "story-with-music.mp4");
    await writeFile(musicPath, musicBuffer);

    await muxMusicOntoVideo({
      videoPath: silentPath,
      musicPath,
      outPath: withMusicPath,
      durationSec: frames.length * secondsPerSlide,
      volume: options?.musicVolume ?? 0.35,
    });

    return readFile(withMusicPath);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export function getFfmpegBinaryPath(): string {
  return resolveFfmpegPath();
}

function probeDuration(filePath: string): Promise<number> {
  const bin = resolveFfmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ["-i", filePath, "-f", "null", "-"], {
      windowsHide: true,
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => reject(error));
    child.on("close", () => {
      const match = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (!match) {
        reject(new Error("Ses süresi okunamadı"));
        return;
      }
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      const seconds = Number(match[3]);
      resolve(hours * 3600 + minutes * 60 + seconds);
    });
  });
}

export type RenderNarratedVideoOptions = {
  frames: Buffer[];
  voiceBuffers: Buffer[];
  talkClipPaths?: Array<string | null>;
  captionBuffers?: Array<Buffer | null>;
  minDurations: number[];
  width: number;
  height: number;
  fps?: number;
  musicBuffer?: Buffer | null;
  musicExt?: string;
  musicVolume?: number;
};

/**
 * Sahne süresi, anlatım bitene kadar uzar. Müzik varsa sesin altında kalır.
 */
export async function renderNarratedVideo(
  options: RenderNarratedVideoOptions
): Promise<Buffer> {
  const count = options.frames.length;
  if (count === 0 || options.voiceBuffers.length !== count) {
    throw new Error("Anlatımlı video için sahne ve ses sayısı eşleşmiyor");
  }

  const fps = options.fps ?? 12;
  const workDir = await mkdtemp(path.join(tmpdir(), "ig-narration-"));

  try {
    const durations: number[] = [];
    const voicePaths: string[] = [];

    for (let i = 0; i < count; i += 1) {
      const rawVoice = path.join(workDir, `voice-raw-${i}.mp3`);
      await writeFile(rawVoice, options.voiceBuffers[i]!);
      const spoken = await probeDuration(rawVoice);
      const visual = Math.min(
        28,
        Math.max(options.minDurations[i] ?? 4, spoken + 0.45)
      );
      durations.push(Number(visual.toFixed(3)));

      const padded = path.join(workDir, `voice-${i}.wav`);
      await runFfmpeg([
        "-y",
        "-i",
        rawVoice,
        "-af",
        `highpass=f=80,equalizer=f=2800:t=q:w=1:g=3,equalizer=f=220:t=q:w=1:g=-1.5,acompressor=threshold=-16dB:ratio=2.4:attack=5:release=90:makeup=3,apad=whole_dur=${visual.toFixed(3)},atrim=0:${visual.toFixed(3)}`,
        "-ar",
        "48000",
        "-ac",
        "2",
        padded,
      ]);
      voicePaths.push(padded);
    }

    const clipPaths: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const slidePath = path.join(workDir, `slide-${i}.jpg`);
      const clipPath = path.join(workDir, `clip-${i}.mp4`);
      await writeFile(slidePath, options.frames[i]!);
      const frames = Math.max(1, Math.round(durations[i]! * fps));
      const talkPath = options.talkClipPaths?.[i] ?? null;
      const captionBuffer = options.captionBuffers?.[i] ?? null;
      const captionPath = captionBuffer
        ? path.join(workDir, `caption-${i}.png`)
        : null;
      if (captionBuffer && captionPath) await writeFile(captionPath, captionBuffer);
      const waterMask = path.join(workDir, `water-${i}.png`);
      const plantMask = path.join(workDir, `plant-${i}.png`);
      await runFfmpeg([
        "-y",
        "-i",
        slidePath,
        "-filter_complex",
        livingPhotoMaskGraph(options.width, options.height),
        "-map",
        "[wmask]",
        "-frames:v",
        "1",
        waterMask,
        "-map",
        "[pmask]",
        "-frames:v",
        "1",
        plantMask,
      ]);
      const maps = livingPhotoMaps(options.width, options.height, fps);
      let filter = livingPhotoGraph(options.width, options.height);
      const ffmpegArgs = [
        "-y",
        "-loop",
        "1",
        "-i",
        slidePath,
        "-loop",
        "1",
        "-i",
        waterMask,
        "-loop",
        "1",
        "-i",
        plantMask,
        ...maps.flatMap((map) => ["-f", "lavfi", "-i", map]),
      ];
      let mapLabel = "[bg]";
      let inputIndex = 7;
      const portrait = options.height > options.width;
      if (talkPath) {
        const hostH = portrait
          ? Math.round(options.height * 0.74)
          : Math.round(options.height * 0.88);
        const hostX = portrait ? 0 : 24;
        const hostW = Math.round((hostH * 540) / 960);
        const cover = Math.min(
          0.98,
          (hostX + hostW + Math.round(options.width * 0.06)) / options.width
        );
        const alpha = "alpha(X\\,Y)";
        const red = "r(X\\,Y)";
        const green = "g(X\\,Y)";
        const blue = "b(X\\,Y)";
        const clean =
          `geq=r='${red}':g='if(gt(${alpha}\\,220)\\,${green}\\,min(${green}\\,${red}+12))'` +
          `:b='if(gt(${alpha}\\,220)\\,${blue}\\,min(${blue}\\,${red}+16))'` +
          `:a='if(gt(${alpha}\\,200)\\,${alpha}\\,${alpha}*${alpha}/255)'`;
        filter += `;[bg][still]blend=all_expr='if(lt(X\\,W*${cover.toFixed(3)})\\,B\\,A)'[plate]`;
        filter += `;[${inputIndex}:v]fps=${fps},scale=-2:${hostH}:flags=lanczos,format=rgba,${clean}[fg]`;
        filter += `;[plate][fg]overlay=x=${hostX}:y='main_h-overlay_h':eof_action=repeat:format=auto[host]`;
        ffmpegArgs.push("-c:v", "libvpx-vp9", "-i", talkPath);
        mapLabel = "[host]";
        inputIndex += 1;
      }
      if (captionPath) {
        filter += `;[${inputIndex}:v]format=rgba[cap];${mapLabel}[cap]overlay=0:0:format=auto,format=yuv420p[v]`;
        ffmpegArgs.push("-loop", "1", "-i", captionPath);
        mapLabel = "[v]";
      } else if (mapLabel === "[host]") {
        filter += `;[host]format=yuv420p[v]`;
        mapLabel = "[v]";
      } else {
        filter += `;[bg]format=yuv420p[v]`;
        mapLabel = "[v]";
      }
      ffmpegArgs.push(
        "-filter_complex",
        filter,
        "-map",
        mapLabel,
        "-frames:v",
        String(frames),
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "-r",
        String(fps),
        clipPath
      );
      await runFfmpeg(ffmpegArgs);
      clipPaths.push(clipPath);
    }

    const videoList = path.join(workDir, "video.txt");
    const voiceList = path.join(workDir, "voice.txt");
    await writeFile(
      videoList,
      clipPaths.map((clip) => `file '${clip.replace(/\\/g, "/")}'`).join("\n"),
      "utf8"
    );
    await writeFile(
      voiceList,
      voicePaths.map((clip) => `file '${clip.replace(/\\/g, "/")}'`).join("\n"),
      "utf8"
    );

    const silentPath = path.join(workDir, "silent.mp4");
    const voicePath = path.join(workDir, "voice.wav");
    await runFfmpeg([
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      videoList,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      silentPath,
    ]);
    await runFfmpeg([
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      voiceList,
      "-c",
      "copy",
      voicePath,
    ]);

    const total = durations.reduce((sum, item) => sum + item, 0);
    const outPath = path.join(workDir, "narrated.mp4");
    const musicBuffer = options.musicBuffer;
    const fadeOut = Math.max(0.4, total - 1.1);

    if (!musicBuffer || musicBuffer.length === 0) {
      await runFfmpeg([
        "-y",
        "-i",
        silentPath,
        "-i",
        voicePath,
        "-filter_complex",
        `[1:a]loudnorm=I=-14:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.12,afade=t=out:st=${fadeOut.toFixed(2)}:d=0.45[a]`,
        "-map",
        "0:v:0",
        "-map",
        "[a]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-shortest",
        outPath,
      ]);
    } else {
      const ext = (options.musicExt || ".mp3").toLowerCase();
      const safeExt = [".mp3", ".m4a", ".aac", ".wav", ".ogg"].includes(ext)
        ? ext
        : ".mp3";
      const musicPath = path.join(workDir, `music${safeExt}`);
      await writeFile(musicPath, musicBuffer);
      const musicGain = Math.min(0.16, Math.max(0.04, options.musicVolume ?? 0.08));
      await runFfmpeg([
        "-y",
        "-i",
        silentPath,
        "-i",
        voicePath,
        "-stream_loop",
        "-1",
        "-i",
        musicPath,
        "-filter_complex",
        [
          `[1:a]asplit=2[vo][vsc]`,
          `[2:a]volume=${musicGain.toFixed(3)},highpass=f=70,afade=t=in:st=0:d=0.6,afade=t=out:st=${fadeOut.toFixed(2)}:d=1.1[mus]`,
          `[mus][vsc]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=260[musd]`,
          `[vo][musd]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=8[a]`,
        ].join(";"),
        "-map",
        "0:v:0",
        "-map",
        "[a]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-shortest",
        outPath,
      ]);
    }

    return readFile(outPath);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
