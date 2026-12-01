import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

const HOST_VOICE = "tr-TR-EmelNeural";

/**
 * Genç kadın anlatıcı. Cümleler net, acele etmeden okunur.
 * Bungalov Masal metnindeki sayılar yalnızca ekranda durur; konuşmada yazıyla geçer.
 */
export async function synthesizeHostLine(text: string): Promise<Buffer> {
  const spoken = text.replace(/\s+/g, " ").trim();
  if (!spoken) {
    throw new Error("Seslendirilecek cümle boş");
  }

  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(
      HOST_VOICE,
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3
    );
    const { audioStream } = tts.toStream(spoken, {
      rate: "+1%",
      pitch: "+2Hz",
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
