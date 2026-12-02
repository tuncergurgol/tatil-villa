import { NextResponse } from "next/server";
import { runSeoGeoWeeklyReport } from "@/lib/seo-geo-weekly-report";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

function readCronSecret(request: Request) {
  return (
    request.headers.get("x-cron-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    new URL(request.url).searchParams.get("secret")
  );
}

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    return NextResponse.json(
      { ok: false, message: "CRON_SECRET tanımlı değil" },
      { status: 503 }
    );
  }

  const provided = readCronSecret(request);
  if (provided !== expected) {
    return NextResponse.json({ ok: false, message: "Yetkisiz" }, { status: 401 });
  }

  const dryRun = new URL(request.url).searchParams.get("dry") === "1";
  const result = await runSeoGeoWeeklyReport({ dryRun });
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
