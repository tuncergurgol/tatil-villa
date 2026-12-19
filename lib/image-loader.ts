"use client";

import type { ImageLoaderProps } from "next/image";
import { toPublicMediaUrl } from "@/lib/public-media-url";

/** Görselleri `/_next/image` ile yeniden işlemden geçirmeden doğrudan sunar. */
export default function tatilImageLoader({ src }: ImageLoaderProps) {
  return toPublicMediaUrl(src);
}
