import { NextResponse } from "next/server";
import { istanbulHour } from "@/lib/customer-reminder-rules";
import { runOptionsFollowUps, runPriceWatches } from "@/lib/customer-reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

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

  const now = new Date();
  const followUps =
    istanbulHour(now) === 11 ? await runOptionsFollowUps(now) : { skipped: true };
  const prices = await runPriceWatches();
  return NextResponse.json({ ok: true, followUps, prices });
}
