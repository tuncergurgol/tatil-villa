"use strict";

import { prisma } from "@/lib/db";
import { getStayNightKeys } from "@/lib/stay-quote";
import { dbDateToDateKey } from "@/lib/villa-period-calendar";
import type { AssistantSearchState } from "@/lib/tatil-assistant-types";

export type AssistantVillaCatalogItem = {
  id: string;
  name: string;
  regionId: string | null;
  regionSlug: string | null;
  regionName: string | null;
};

function fold(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compact(text: string) {
  return fold(text).replace(/\s+/g, "");
}

const STOP = new Set([
  "villa",
  "villasi",
  "villası",
  "icin",
  "fiyat",
  "bilgisi",
  "alacaktim",
  "alicaktim",
  "istiyorum",
  "isterim",
  "bakarim",
  "merhaba",
  "selam",
]);

export async function loadAssistantVillaCatalog(): Promise<AssistantVillaCatalogItem[]> {
  const rows = await prisma.villa.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      regionId: true,
      region: { select: { slug: true, name: true } },
    },
    orderBy: { name: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    regionId: row.regionId,
    regionSlug: row.region?.slug ?? null,
    regionName: row.region?.name ?? null,
  }));
}

/** Metindeki villa adını katalogdan yakalar (en uzun eşleşme). */
export function matchNamedVilla(
  text: string,
  catalog: AssistantVillaCatalogItem[]
): AssistantVillaCatalogItem | null {
  const folded = fold(text);
  const packed = compact(text);
  if (!folded || catalog.length === 0) return null;

  let best: { item: AssistantVillaCatalogItem; score: number } | null = null;
  for (const item of catalog) {
    const nameFold = fold(item.name);
    const namePack = compact(item.name);
    if (!nameFold || nameFold.length < 3) continue;

    const bare = nameFold
      .replace(/\bvilla\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const barePack = compact(bare);
    const tokens = bare.split(/\s+/).filter((t) => t && !STOP.has(t) && t.length >= 3);

    let score = 0;
    if (folded.includes(nameFold) || packed.includes(namePack)) {
      score = nameFold.length + 20;
    } else if (bare && (folded.includes(bare) || packed.includes(barePack))) {
      score = bare.length + 12;
    } else if (
      tokens.length > 0 &&
      tokens.every((token) => folded.includes(token) || packed.includes(token))
    ) {
      score = tokens.join("").length + 6;
    } else if (
      /villa/.test(folded) &&
      tokens.some((token) => token.length >= 4 && folded.includes(token))
    ) {
      const hit = tokens.find((token) => token.length >= 4 && folded.includes(token));
      score = (hit?.length ?? 0) + 3;
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { item, score };
    }
  }
  return best?.item ?? null;
}

export function applyNamedVillaToState(
  state: AssistantSearchState,
  hit: AssistantVillaCatalogItem
): AssistantSearchState {
  const next: AssistantSearchState = {
    ...state,
    requestedVillaId: hit.id,
    requestedVillaName: hit.name,
  };
  if (hit.regionSlug) {
    next.regionSlugs = [hit.regionSlug];
    next.regionAny = false;
    next.regionTrail = {
      ...(next.regionTrail ?? {}),
      ...(hit.regionName
        ? { mahalle: { name: hit.regionName, slug: hit.regionSlug } }
        : {}),
    };
  }
  return next;
}

export async function villaStayHasPrice(
  villaId: string,
  checkIn: string,
  checkOut: string
) {
  const nights = getStayNightKeys(checkIn, checkOut);
  if (!villaId || nights.length === 0) return false;
  const days = await prisma.villaPricePeriodDay.findMany({
    where: {
      villaId,
      date: {
        gte: new Date(`${checkIn}T00:00:00.000Z`),
        lt: new Date(`${checkOut}T00:00:00.000Z`),
      },
      nightlyPrice: { gt: 0 },
    },
    select: { date: true },
  });
  const covered = new Set(
    days.map((day) => dbDateToDateKey(new Date(day.date))).filter((key) => nights.includes(key))
  );
  return covered.size === nights.length;
}

export async function villaYearHasPrice(villaId: string, year: string) {
  if (!villaId || !/^\d{4}$/.test(year)) return false;
  const next = String(Number(year) + 1);
  const day = await prisma.villaPricePeriodDay.findFirst({
    where: {
      villaId,
      nightlyPrice: { gt: 0 },
      date: {
        gte: new Date(`${year}-01-01T00:00:00.000Z`),
        lt: new Date(`${next}-01-01T00:00:00.000Z`),
      },
    },
    select: { id: true },
  });
  return Boolean(day);
}

/** "Farklı seçenek ister misiniz?" sorusuna evet/hayır. */
export function classifyAltOptionsReply(
  text: string
): "yes" | "no" | null {
  const folded = fold(text);
  if (!folded) return null;

  const wantsVilla =
    /hayir/.test(folded) ||
    /istemiyorum|istemem|gerek yok|lazim degil/.test(folded) ||
    /\b(bu villa|ayni villa|sadece)\b/.test(folded) ||
    (/istiyorum|isterim/.test(folded) && /villa/.test(folded));

  const wantsAlt =
    /^(evet|olur|tabii|tabi|tamam|ok|okay)(\s|$)/.test(folded) ||
    /farkli|baska|alternatif|secenek sun|sunabilirsin|sunarman|goster|gosterir/.test(
      folded
    );

  if (wantsVilla && wantsAlt) {
    if (/hayir/.test(folded) || /istiyorum|isterim/.test(folded)) return "no";
    return "yes";
  }
  if (wantsVilla) return "no";
  if (wantsAlt) return "yes";
  return null;
}

export function parseVillaIdNote(note: string) {
  const match = /^villaId:([a-z0-9_-]+)/i.exec(note.trim());
  return match?.[1] ?? "";
}

export function villaIdNote(villaId: string) {
  return villaId ? `villaId:${villaId}` : "";
}
