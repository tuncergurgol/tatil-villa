import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import path from "node:path";
import { auth } from "@/auth";
import {
  generateHostNarratedVideoBuffer,
  generateInstagramStoryVideoBuffer,
} from "@/lib/instagram-story/generate";
import { readPromoMusic } from "@/lib/instagram-story/host-assets";
import { INSTAGRAM_STORY_MODES } from "@/lib/instagram-story/types";
import {
  createStoryVideoJob,
  failStoryVideoJob,
  finishStoryVideoJob,
  readStoryVideoJob,
} from "@/lib/instagram-story/video-jobs";
import { PUBLIC_SITE_KEYS } from "@/lib/public-site-keys";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_MUSIC_BYTES = 15 * 1024 * 1024;

const bodySchema = z
  .object({
    mode: z.enum(INSTAGRAM_STORY_MODES).default("villa"),
    villaId: z.string().min(1).optional(),
    categoryId: z.string().min(1).optional(),
    regionId: z.string().min(1).optional(),
    imageUrls: z.array(z.string().min(1)).min(1).max(24),
    siteKey: z.enum(PUBLIC_SITE_KEYS).optional(),
    tagline: z.string().max(80).optional(),
    meta: z.string().max(120).optional(),
    location: z.string().max(120).optional(),
    ctaLabel: z.string().max(80).optional(),
    secondsPerSlide: z.coerce.number().min(2).max(8).optional(),
    musicVolume: z.coerce.number().min(0.05).max(1).optional(),
    musicKey: z.string().max(40).optional(),
    narration: z.enum(["reel", "promo"]).optional(),
    canvas: z.enum(["1080x1920", "1920x1080", "1920x1920"]).optional(),
    sceneImageUrls: z.array(z.string()).max(12).optional(),
    sceneLines: z
      .array(
        z.object({
          overlay: z.string().max(120),
          speech: z.string().max(800),
        })
      )
      .max(8)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "villa" && !value.villaId) {
      ctx.addIssue({
        code: "custom",
        message: "Villa seçilmedi",
        path: ["villaId"],
      });
    }
    if (value.mode === "category" && !value.categoryId) {
      ctx.addIssue({
        code: "custom",
        message: "Kategori seçilmedi",
        path: ["categoryId"],
      });
    }
    if (value.mode === "region" && !value.regionId) {
      ctx.addIssue({
        code: "custom",
        message: "Bölge seçilmedi",
        path: ["regionId"],
      });
    }
    if (value.mode === "villa" && value.imageUrls.length > 8) {
      ctx.addIssue({
        code: "custom",
        message: "Villa modunda en fazla 8 görsel",
        path: ["imageUrls"],
      });
    }
  });

function parseSceneLines(
  raw: FormDataEntryValue | null
): Array<{ overlay: string; speech: string }> | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return undefined;
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const overlay = "overlay" in item ? String(item.overlay ?? "") : "";
      const speech = "speech" in item ? String(item.speech ?? "") : "";
      return [{ overlay, speech }];
    });
  } catch {
    return undefined;
  }
}

function parseImageUrls(raw: FormDataEntryValue | null): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Geçersiz form verisi" }, { status: 400 });
  }

  const modeRaw = String(form.get("mode") || "villa");
  const parsed = bodySchema.safeParse({
    mode: modeRaw,
    villaId: form.get("villaId") || undefined,
    categoryId: form.get("categoryId") || undefined,
    regionId: form.get("regionId") || undefined,
    imageUrls: parseImageUrls(form.get("imageUrls")),
    siteKey: form.get("siteKey") || undefined,
    tagline: form.get("tagline") || undefined,
    meta: form.get("meta") || undefined,
    location: form.get("location") || undefined,
    ctaLabel: form.get("ctaLabel") || undefined,
    secondsPerSlide: form.get("secondsPerSlide") || undefined,
    musicVolume: form.get("musicVolume") || undefined,
    musicKey: form.get("musicKey") || undefined,
    narration: form.get("narration") || undefined,
    canvas: form.get("canvas") || undefined,
    sceneImageUrls: parseImageUrls(form.get("sceneImageUrls")),
    sceneLines: parseSceneLines(form.get("sceneLines")),
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Geçersiz istek" },
      { status: 400 }
    );
  }

  let musicBuffer: Buffer | null = null;
  let musicExt = ".mp3";
  const musicEntry = form.get("music");
  if (musicEntry instanceof File && musicEntry.size > 0) {
    if (musicEntry.size > MAX_MUSIC_BYTES) {
      return NextResponse.json(
        { error: "Müzik dosyası en fazla 15 MB olabilir" },
        { status: 400 }
      );
    }
    const type = musicEntry.type || "";
    if (
      type &&
      !type.startsWith("audio/") &&
      type !== "application/octet-stream"
    ) {
      return NextResponse.json(
        { error: "Yalnızca ses dosyası yükleyin (mp3, m4a, wav)" },
        { status: 400 }
      );
    }
    musicExt = path.extname(musicEntry.name || "").toLowerCase() || ".mp3";
    musicBuffer = Buffer.from(await musicEntry.arrayBuffer());
  } else if (parsed.data.narration && parsed.data.musicKey) {
    musicBuffer = await readPromoMusic(parsed.data.musicKey);
    musicExt = ".mp3";
  }

  const shared = {
    ...parsed.data,
    musicBuffer,
    musicExt,
    musicVolume: parsed.data.musicVolume,
  };
  const narration = parsed.data.narration;
  const jobId = createStoryVideoJob();
  const started = Date.now();
  setTimeout(() => {
    void (async () => {
      try {
        console.log(`[story-video] ${jobId} başladı`);
        const result = narration
          ? await generateHostNarratedVideoBuffer({
              ...shared,
              narration,
              sceneImageUrls: parsed.data.sceneImageUrls,
              sceneLines: parsed.data.sceneLines,
            })
          : await generateInstagramStoryVideoBuffer(shared);
        finishStoryVideoJob(jobId, result.buffer, result.fileName);
        console.log(
          `[story-video] ${jobId} hazır ${Math.round((Date.now() - started) / 1000)}sn ${result.buffer.length}`
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Story videosu üretilemedi";
        failStoryVideoJob(jobId, message);
        console.error(`[story-video] ${jobId} hata: ${message}`);
      }
    })();
  }, 0);

  return NextResponse.json({ jobId });
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
  }

  const jobId = request.nextUrl.searchParams.get("jobId")?.trim() ?? "";
  if (!jobId) {
    return NextResponse.json({ error: "İş numarası yok" }, { status: 400 });
  }

  const job = readStoryVideoJob(jobId);
  if (!job) {
    return NextResponse.json(
      { error: "Video işi bulunamadı. Yeniden üretin." },
      { status: 404 }
    );
  }
  if (job.status === "running") {
    return NextResponse.json(
      { status: "running" },
      { status: 202, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (job.status === "error") {
    return NextResponse.json({ error: job.error }, { status: 500 });
  }

  return new NextResponse(new Uint8Array(job.buffer), {
    status: 200,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(job.buffer.length),
      "Content-Disposition": `attachment; filename="${job.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
