export type WahaSessionStatus =
  | "STOPPED"
  | "STARTING"
  | "SCAN_QR_CODE"
  | "WORKING"
  | "FAILED"
  | string;

export type WahaSessionInfo = {
  name: string;
  status?: WahaSessionStatus;
  me?: {
    id?: string;
    pushName?: string;
  } | null;
};

export type WahaQrResponse = {
  mimetype?: string;
  data?: string;
};

export type WahaPairingCodeResponse = {
  code?: string;
};

export type NormalizedWahaConnection = {
  status: string;
  pushName: string | null;
  phoneId: string | null;
  rawStatus: WahaSessionStatus | null;
};

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.trim().replace(/\/$/, "");
}

function buildHeaders(apiKey: string, extra?: Record<string, string>) {
  return {
    "X-Api-Key": apiKey,
    Accept: "application/json",
    "Content-Type": "application/json",
    ...extra,
  };
}

async function parseWahaError(res: Response) {
  const text = await res.text().catch(() => "");
  try {
    const json = JSON.parse(text) as {
      message?: string | string[];
      error?: string;
      detail?: string;
    };
    const message = json.message;
    if (Array.isArray(message)) return message.join(", ");
    return (
      message ??
      json.error ??
      json.detail ??
      text ??
      `WAHA API hata (${res.status})`
    );
  } catch {
    return text || `WAHA API hata (${res.status})`;
  }
}

export async function wahaRequest<T>(
  baseUrl: string,
  apiKey: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...buildHeaders(apiKey),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (!res.ok) {
    throw new Error(await parseWahaError(res));
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export function normalizePhoneNumberForWaha(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) {
    digits = `90${digits.slice(1)}`;
  }
  return digits;
}

export function mapWahaStatus(status: WahaSessionStatus | null | undefined): string {
  if (!status) return "STOPPED";
  if (status === "WORKING") return "WORKING";
  if (status === "SCAN_QR_CODE") return "SCAN_QR_CODE";
  if (status === "STARTING") return "STARTING";
  if (status === "FAILED") return "FAILED";
  if (status === "STOPPED") return "STOPPED";
  return status;
}

export function normalizeWahaConnection(
  session: WahaSessionInfo | null
): NormalizedWahaConnection | null {
  if (!session) return null;
  const phoneId = session.me?.id?.trim() || null;
  const pushName = session.me?.pushName?.trim() || null;
  const rawStatus = session.status ?? null;
  const status =
    phoneId && mapWahaStatus(rawStatus) !== "WORKING"
      ? "WORKING"
      : mapWahaStatus(rawStatus);

  return {
    status,
    pushName,
    phoneId,
    rawStatus,
  };
}

export function getDockerReachableWebhookUrl(webhookUrl: string) {
  try {
    const url = new URL(webhookUrl);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      url.hostname = "host.docker.internal";
    }
    return url.toString();
  } catch {
    return webhookUrl;
  }
}

export async function getWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string
) {
  try {
    return await wahaRequest<WahaSessionInfo>(
      baseUrl,
      apiKey,
      `/api/sessions/${encodeURIComponent(sessionName)}`
    );
  } catch {
    return null;
  }
}

export async function getWahaConnectionState(
  baseUrl: string,
  apiKey: string,
  sessionName: string
) {
  const session = await getWahaSession(baseUrl, apiKey, sessionName);
  return normalizeWahaConnection(session);
}

export async function createWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  webhookUrl?: string,
  webhookSecret?: string
) {
  const config: Record<string, unknown> = {
    client: {
      deviceName: "Tatildeyiz",
      browserName: "Chrome",
    },
  };

  if (webhookUrl?.trim()) {
    const url = new URL(getDockerReachableWebhookUrl(webhookUrl));
    if (webhookSecret) {
      url.searchParams.set("secret", webhookSecret);
    }
    config.webhooks = [
      {
        url: url.toString(),
        events: ["message", "session.status"],
      },
    ];
  }

  return wahaRequest<WahaSessionInfo>(baseUrl, apiKey, "/api/sessions", {
    method: "POST",
    body: JSON.stringify({
      name: sessionName,
      config,
    }),
  });
}

export async function startWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string
) {
  return wahaRequest<WahaSessionInfo>(
    baseUrl,
    apiKey,
    `/api/sessions/${encodeURIComponent(sessionName)}/start`,
    { method: "POST" }
  );
}

export async function restartWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string
) {
  return wahaRequest<WahaSessionInfo>(
    baseUrl,
    apiKey,
    `/api/sessions/${encodeURIComponent(sessionName)}/restart`,
    { method: "POST" }
  );
}

export async function logoutWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string
) {
  return wahaRequest(
    baseUrl,
    apiKey,
    `/api/sessions/${encodeURIComponent(sessionName)}/logout`,
    { method: "POST" }
  );
}

export async function ensureWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  webhookUrl?: string,
  webhookSecret?: string
) {
  const existing = await getWahaSession(baseUrl, apiKey, sessionName);
  if (existing) {
    if (existing.status === "STOPPED" || existing.status === "FAILED") {
      try {
        await startWahaSession(baseUrl, apiKey, sessionName);
      } catch {
        // start başarısız olsa da mevcut oturum kullanılabilir
      }
    }
    return existing;
  }

  return createWahaSession(
    baseUrl,
    apiKey,
    sessionName,
    webhookUrl,
    webhookSecret
  );
}

export async function forceRestartWahaSession(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  webhookUrl?: string,
  webhookSecret?: string
) {
  try {
    await logoutWahaSession(baseUrl, apiKey, sessionName);
  } catch {
    // ignore
  }

  try {
    await restartWahaSession(baseUrl, apiKey, sessionName);
  } catch {
    try {
      await startWahaSession(baseUrl, apiKey, sessionName);
    } catch {
      await createWahaSession(
        baseUrl,
        apiKey,
        sessionName,
        webhookUrl,
        webhookSecret
      );
    }
  }
}

export async function getWahaQrDataUrl(
  baseUrl: string,
  apiKey: string,
  sessionName: string
): Promise<string | null> {
  try {
    const data = await wahaRequest<WahaQrResponse>(
      baseUrl,
      apiKey,
      `/api/${encodeURIComponent(sessionName)}/auth/qr?format=image`,
      {
        headers: {
          Accept: "application/json",
        },
      }
    );
    if (!data?.data) return null;
    const mime = data.mimetype || "image/png";
    if (data.data.startsWith("data:")) return data.data;
    return `data:${mime};base64,${data.data}`;
  } catch {
    return null;
  }
}

export async function requestWahaPairingCode(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  phoneNumber: string
) {
  const data = await wahaRequest<WahaPairingCodeResponse>(
    baseUrl,
    apiKey,
    `/api/${encodeURIComponent(sessionName)}/auth/request-code`,
    {
      method: "POST",
      body: JSON.stringify({ phoneNumber }),
    }
  );
  return data?.code?.trim() || null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isWahaSessionAvailabilityError(message: string) {
  const lower = message.toLowerCase();
  return (
    lower.includes("session status is not as expected") ||
    lower.includes("session not found") ||
    lower.includes("session is not working")
  );
}

export function isWahaLidResolutionError(message: string) {
  const lower = message.toLowerCase();
  return lower.includes("no lid for user");
}

export function parseWahaUserFacingError(message: string): string {
  const trimmed = message.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return trimmed;
  }

  try {
    const json = JSON.parse(trimmed) as {
      message?: string | string[];
      exception?: { message?: string };
      response?: { error?: string; message?: string };
    };

    const candidates = [
      json.exception?.message,
      json.response?.error,
      typeof json.response?.message === "string"
        ? json.response.message
        : undefined,
      Array.isArray(json.message) ? json.message.join(", ") : json.message,
    ].filter((value): value is string => Boolean(value?.trim()));

    if (candidates.length > 0) {
      return candidates[0]!;
    }
  } catch {
    // ignore JSON parse errors
  }

  return trimmed.length > 180 ? "WhatsApp mesajı gönderilemedi" : trimmed;
}

export function translateWahaUserError(message: string) {
  const parsed = parseWahaUserFacingError(message);
  const lower = parsed.toLowerCase();

  if (lower.includes("session status is not as expected")) {
    return "Bildirim WhatsApp oturumu hazır değil. Admin → Acente → Bildirim WhatsApp sayfasından bağlantıyı kontrol edin veya oturumu yeniden başlatın.";
  }
  if (lower.includes("scan_qr_code") || lower.includes("scan qr")) {
    return "WhatsApp yeniden eşleştirme gerekiyor. Bildirim WhatsApp sayfasından QR kodu okutun.";
  }
  if (isWahaLidResolutionError(parsed)) {
    return "WhatsApp bu numaraya mesaj gönderemedi. Ülke kodunu kontrol edin; numara WhatsApp'ta kayıtlı olmalıdır.";
  }
  if (
    lower.includes("numberexists") &&
    lower.includes("false")
  ) {
    return "Bu numara WhatsApp'ta kayıtlı görünmüyor. Ülke kodunu ve numarayı kontrol edin.";
  }

  return parsed;
}

type WahaCheckExistsResponse = {
  numberExists?: boolean;
  chatId?: string;
};

type WahaLidLookupResponse = {
  lid?: string;
};

export type ResolveWahaChatIdResult =
  | { ok: true; chatId: string }
  | { ok: false; error: string };

export async function resolveWahaOutboundChatId(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  phoneDigits: string
): Promise<ResolveWahaChatIdResult> {
  const digits = phoneDigits.replace(/\D/g, "");
  if (!digits || digits.length < 8) {
    return { ok: false, error: "Geçersiz telefon numarası" };
  }

  let knownMissing = false;
  try {
    const check = await wahaRequest<WahaCheckExistsResponse>(
      baseUrl,
      apiKey,
      `/api/contacts/check-exists?session=${encodeURIComponent(sessionName)}&phone=${encodeURIComponent(digits)}`
    );

    if (check.numberExists === false) {
      knownMissing = true;
    } else if (check.chatId?.trim()) {
      return { ok: true, chatId: check.chatId.trim() };
    }
  } catch {
    // check-exists başarısızsa lid / @c.us fallback
  }

  try {
    const lidResponse = await wahaRequest<WahaLidLookupResponse>(
      baseUrl,
      apiKey,
      `/api/${encodeURIComponent(sessionName)}/lids/pn/${encodeURIComponent(digits)}`
    );
    const lid = lidResponse.lid?.trim();
    if (lid) {
      return {
        ok: true,
        chatId: lid.includes("@") ? lid : `${lid}@lid`,
      };
    }
  } catch {
    // ignore
  }

  if (knownMissing) {
    return {
      ok: false,
      error:
        "Bu numara WhatsApp'ta kayıtlı görünmüyor. Telefon alanındaki ülke kodunu ve numarayı kontrol edin.",
    };
  }

  return { ok: true, chatId: `${digits}@c.us` };
}

export function isWahaSessionReady(
  connection: NormalizedWahaConnection | null | undefined
) {
  if (!connection) return false;
  return connection.status === "WORKING" || Boolean(connection.phoneId);
}

export async function waitForWahaSessionReady(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  options?: { attempts?: number; delayMs?: number }
) {
  const attempts = options?.attempts ?? 10;
  const delayMs = options?.delayMs ?? 1000;

  for (let index = 0; index < attempts; index += 1) {
    const connection = await getWahaConnectionState(baseUrl, apiKey, sessionName);
    if (isWahaSessionReady(connection)) {
      return connection;
    }
    if (connection?.status === "FAILED") {
      return connection;
    }
    await sleep(delayMs);
  }

  return getWahaConnectionState(baseUrl, apiKey, sessionName);
}

export async function recoverWahaSessionForSend(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  webhookUrl?: string,
  webhookSecret?: string
) {
  const current = await getWahaConnectionState(baseUrl, apiKey, sessionName);

  if (isWahaSessionReady(current)) {
    return current;
  }

  if (!current || current.status === "STOPPED" || current.status === "FAILED") {
    try {
      await ensureWahaSession(
        baseUrl,
        apiKey,
        sessionName,
        webhookUrl,
        webhookSecret
      );
    } catch {
      try {
        await startWahaSession(baseUrl, apiKey, sessionName);
      } catch {
        // ignore
      }
    }
  } else {
    try {
      await restartWahaSession(baseUrl, apiKey, sessionName);
    } catch {
      // ignore
    }
  }

  return waitForWahaSessionReady(baseUrl, apiKey, sessionName, {
    attempts: 12,
    delayMs: 1000,
  });
}

/** WAHA API ile bireysel WhatsApp metin mesajı */
export async function sendWahaTextMessage(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  chatId: string,
  text: string
) {
  const normalizedChatId = chatId.includes("@")
    ? chatId
    : `${chatId.replace(/\D/g, "")}@c.us`;

  return wahaRequest(baseUrl, apiKey, "/api/sendText", {
    method: "POST",
    body: JSON.stringify({
      session: sessionName,
      chatId: normalizedChatId,
      text,
    }),
  });
}

export async function sendWahaTextMessageToPhone(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  phoneDigits: string,
  text: string
) {
  const resolved = await resolveWahaOutboundChatId(
    baseUrl,
    apiKey,
    sessionName,
    phoneDigits
  );
  if (!resolved.ok) {
    throw new Error(resolved.error);
  }

  try {
    await sendWahaTextMessage(
      baseUrl,
      apiKey,
      sessionName,
      resolved.chatId,
      text
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isWahaLidResolutionError(message)) {
      throw error;
    }

    const retry = await resolveWahaOutboundChatId(
      baseUrl,
      apiKey,
      sessionName,
      phoneDigits
    );
    if (!retry.ok) {
      throw new Error(retry.error);
    }

    await sendWahaTextMessage(
      baseUrl,
      apiKey,
      sessionName,
      retry.chatId,
      text
    );
  }
}

export async function sendWahaTextMessageWithRecovery(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  number: string,
  text: string,
  options?: {
    webhookUrl?: string;
    webhookSecret?: string;
  }
) {
  const send = () =>
    sendWahaTextMessageToPhone(
      baseUrl,
      apiKey,
      sessionName,
      number.replace(/\D/g, ""),
      text
    );

  try {
    await send();
    return;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isWahaSessionAvailabilityError(message)) {
      throw error;
    }
  }

  const recovered = await recoverWahaSessionForSend(
    baseUrl,
    apiKey,
    sessionName,
    options?.webhookUrl,
    options?.webhookSecret
  );

  if (!isWahaSessionReady(recovered)) {
    throw new Error(
      translateWahaUserError(
        "Session status is not as expected. Try again later or restart the session"
      )
    );
  }

  await send();
}

export type WahaChatId =
  | string
  | {
      _serialized?: string;
      user?: string;
      server?: string;
    };

export type WahaChatSummary = {
  id: WahaChatId;
  name?: string | null;
  isGroup?: boolean;
  timestamp?: number;
  lastMessage?: {
    body?: string;
    fromMe?: boolean;
    timestamp?: number;
  } | null;
};

export type WahaChatMessage = {
  id?: unknown;
  timestamp?: number;
  from?: string;
  fromMe?: boolean;
  body?: string;
  text?: string;
  hasMedia?: boolean;
  _data?: {
    type?: string;
    caption?: string;
    body?: string;
  };
};

export function serializeWahaChatId(id: WahaChatId | null | undefined): string {
  if (!id) return "";
  if (typeof id === "string") return id.trim();
  if (id._serialized?.trim()) return id._serialized.trim();
  if (id.user && id.server) return `${id.user}@${id.server}`;
  return "";
}

export function isIndividualWahaChat(chat: WahaChatSummary) {
  if (chat.isGroup) return false;
  const chatId = serializeWahaChatId(chat.id);
  if (!chatId) return false;
  if (chatId.includes("@g.us")) return false;
  if (chatId.includes("status@")) return false;
  if (chatId.includes("@broadcast")) return false;
  return true;
}

export async function listWahaChats(
  baseUrl: string,
  apiKey: string,
  sessionName: string
) {
  const data = await wahaRequest<WahaChatSummary[] | { chats?: WahaChatSummary[] }>(
    baseUrl,
    apiKey,
    `/api/${encodeURIComponent(sessionName)}/chats`
  );
  return Array.isArray(data) ? data : data?.chats ?? [];
}

function wahaMessageKey(message: WahaChatMessage) {
  const id = message.id;
  if (typeof id === "string" && id.trim()) return id.trim();
  if (id && typeof id === "object" && "_serialized" in id) {
    const serialized = (id as { _serialized?: string })._serialized;
    if (serialized?.trim()) return serialized.trim();
  }
  return `${message.timestamp ?? ""}:${message.from ?? ""}:${(message.body ?? "").slice(0, 40)}`;
}

export async function listWahaChatMessages(
  baseUrl: string,
  apiKey: string,
  sessionName: string,
  chatId: string,
  options?: { pageSize?: number; maxMessages?: number }
) {
  const pageSize = options?.pageSize ?? 100;
  const maxMessages = options?.maxMessages ?? 800;
  const encodedChatId = encodeURIComponent(chatId);
  const collected: WahaChatMessage[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let oldestTimestamp: number | null = null;
  let useTimestampCursor = false;

  while (collected.length < maxMessages) {
    const limit = Math.min(pageSize, maxMessages - collected.length);
    const params = new URLSearchParams({
      limit: String(limit),
      downloadMedia: "false",
    });
    if (useTimestampCursor && oldestTimestamp != null) {
      params.set("filter.timestamp.lte", String(oldestTimestamp));
    } else if (offset > 0) {
      params.set("offset", String(offset));
    }

    let page: WahaChatMessage[] = [];
    try {
      const data = await wahaRequest<WahaChatMessage[] | { messages?: WahaChatMessage[] }>(
        baseUrl,
        apiKey,
        `/api/${encodeURIComponent(sessionName)}/chats/${encodedChatId}/messages?${params.toString()}`
      );
      page = Array.isArray(data) ? data : data?.messages ?? [];
    } catch {
      break;
    }

    if (!page.length) break;

    let added = 0;
    let pageOldest: number | null = null;
    for (const message of page) {
      const key = wahaMessageKey(message);
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(message);
      added += 1;
      const timestamp = Number(message.timestamp ?? 0);
      if (timestamp && (pageOldest == null || timestamp < pageOldest)) {
        pageOldest = timestamp;
      }
    }

    if (added === 0) {
      if (!useTimestampCursor && oldestTimestamp != null) {
        useTimestampCursor = true;
        continue;
      }
      break;
    }
    if (page.length < limit) break;

    offset += page.length;
    if (pageOldest != null) oldestTimestamp = pageOldest - 1;
  }

  return collected;
}
