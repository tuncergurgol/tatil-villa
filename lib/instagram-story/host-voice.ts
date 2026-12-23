import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { NarrationFormat } from "@/lib/instagram-story/reel-script";
import { readHostVoiceTake } from "@/lib/instagram-story/host-assets";

const HOST_VOICE = "tr-TR-EmelNeural";

/**
 * Önce Bizim Kız'ın kayıtlı okuması. Kayıt yoksa aynı metin, daha canlı bir tempoyla okunur.
 */
export async function synthesizeHostLine(
  text: string,
  format?: NarrationFormat,
  sceneIndex?: number
): Promise<Buffer> {
  const spoken = text.replace(/\s+/g, " ").trim();
  if (!spoken) {
    throw new Error("Seslendirilecek cümle boş");
  }

  if (format && sceneIndex != null) {
    const take = await readHostVoiceTake(format, sceneIndex, spoken);
    if (take && take.length > 800) return take;
  }

  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(
      HOST_VOICE,
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3
    );
    const { audioStream } = tts.toStream(spoken, {
      rate: "+8%",
      pitch: "+4Hz",
    });
    const chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on("data", (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.from(chunk));
      });
      audioStream.on("end", () => resolve());
      audioStream.on("error", reject);
    });
    const audio = Buffer.concat(chunks);
    if (audio.length < 800) {
      throw new Error("Anlatım sesi oluşmadı");
    }
    return audio;
  } catch (error) {
    const message = error instanceof Error ? error.message : "bilinmeyen hata";
    throw new Error(`Host anlatımı üretilemedi: ${message}`);
  } finally {
    tts.close();
  }
}
