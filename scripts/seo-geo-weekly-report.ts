/**
 * Dört public sitenin SEO + GEO taramasını yapar ve tuncer@tatildeyiz.com.tr adresine yollar.
 * Cron: her Pazartesi 07:00 Europe/Istanbul, /api/cron/seo-geo-report
 *
 * Çalıştır: npx tsx scripts/seo-geo-weekly-report.ts [--dry-run]
 */
import { runSeoGeoWeeklyReport } from "../lib/seo-geo-weekly-report";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const result = await runSeoGeoWeeklyReport({ dryRun });
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}

void main().catch((error) => {
  console.error("[seo-geo-weekly-report]", error);
  process.exit(1);
});
