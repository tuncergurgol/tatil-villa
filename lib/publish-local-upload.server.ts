import { getR2ConfigFromEnv, guessContentType, uploadBufferToR2 } from "@/lib/r2-storage";

/** Yerel `/uploads/...` dosyasını public R2 anahtarına kopyalar. villa-documents hariç. */
export async function publishLocalUploadToR2(
  publicPath: string,
  body: Buffer,
  contentType?: string
) {
  const config = getR2ConfigFromEnv();
  if (!config) return null;
  const path = publicPath.trim();
  if (!path.startsWith("/uploads/")) return null;
  if (path.startsWith("/uploads/villa-documents/")) return null;

  const objectKey = path.replace(/^\/+/, "");
  const fileName = objectKey.split("/").pop() || "image.webp";
  return uploadBufferToR2({
    config,
    objectKey,
    body,
    contentType: contentType || guessContentType(fileName),
  });
}
