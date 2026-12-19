import { runSeoGeoAudit } from "../lib/seo-geo-weekly-audit";

async function main() {
  const audit = await runSeoGeoAudit();
  const open = audit.findings.filter((f) => f.open);
  console.log(
    JSON.stringify(
      {
        ranAt: audit.ranAt,
        openCount: open.length,
        foreignSharePercent: audit.foreignSharePercent,
        open: open.map((f) => ({
          severity: f.severity,
          topic: f.topic,
          evidence: f.evidence,
        })),
      },
      null,
      2
    )
  );
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});