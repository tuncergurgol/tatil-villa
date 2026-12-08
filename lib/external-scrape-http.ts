/**
 * Harici villa scrape HTTP istemcisi.
 * EXTERNAL_SCRAPE_PROXY tanımlıysa tüm istekler o proxy üzerinden gider
 * (hepsivilla / villavillam Cloudflare IP engeli için).
 */

import { ProxyAgent, fetch as undiciFetch } from "undici";

export function getExternalScrapeProxyUrl(): string | undefined {
  const raw = process.env.EXTERNAL_SCRAPE_PROXY?.trim();
  return raw || undefined;
}

export function hasExternalScrapeProxy(): boolean {
  return Boolean(getExternalScrapeProxyUrl());
}

let cachedAgent: ProxyAgent | null | undefined;

function getProxyAgent(): ProxyAgent | undefined {
  if (cachedAgent !== undefined) {
    return cachedAgent ?? undefined;
  }
  const url = getExternalScrapeProxyUrl();
  if (!url) {
    cachedAgent = null;
    return undefined;
  }
  cachedAgent = new ProxyAgent(url);
  return cachedAgent;
}

/** Test / hot-reload için agent önbelleğini temizle. */
export function resetExternalScrapeProxyAgent(): void {
  const agent = cachedAgent;
  cachedAgent = undefined;
  if (agent) {
    void agent.close().catch(() => undefined);
  }
}

export async function scrapeHttpFetch(
  url: string,
  init?: RequestInit
): Promise<Response> {
  const agent = getProxyAgent();
  if (!agent) {
    return fetch(url, init);
  }

  const headers = new Headers(init?.headers);
  const method = init?.method ?? "GET";
  const body = init?.body;
  if (
    body != null &&
    typeof body !== "string" &&
    !(body instanceof Uint8Array) &&
    !(body instanceof Buffer)
  ) {
    // Proxy yolunda yalnızca string/Buffer body kullanıyoruz (scrape AJAX).
    throw new Error("scrapeHttpFetch: desteklenmeyen body tipi");
  }

  const response = await undiciFetch(url, {
    method,
    headers,
    body: body as string | Buffer | Uint8Array | undefined,
    redirect: init?.redirect ?? "follow",
    dispatcher: agent,
  });

  return response as unknown as Response;
}
