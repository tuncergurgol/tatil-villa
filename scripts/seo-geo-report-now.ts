import { config } from "dotenv";
import { resolve } from "node:path";
import { runSeoGeoWeeklyReport } from "../lib/seo-geo-weekly-report";

config({ path: resolve(process.cwd(), ".env") });

async function main() {
  const result = await runSeoGeoWeeklyReport();
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});