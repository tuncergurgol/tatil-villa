import { sendCompanyMail } from "@/lib/email";
import { getCompanySettings } from "@/lib/queries/company-settings";
import {
  runSeoGeoAudit,
  type SeoGeoAudit,
  type SeoGeoFinding,
  type SeoGeoSiteAudit,
} from "@/lib/seo-geo-weekly-audit";

export const SEO_GEO_REPORT_EMAIL = "tuncer@tatildeyiz.com.tr";

export type SeoGeoReportResult = {
  ok: boolean;
  emailSent: boolean;
  to: string;
  subject: string;
  ranAt: string;
  openCount: number;
  foreignSharePercent: number;
  message?: string;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatCount(value: number) {
  return new Intl.NumberFormat("tr-TR").format(value);
}

function listingCell(site: SeoGeoSiteAudit) {
  if (site.llmsListingCount == null) return "—";
  const label = site.llmsListingLabel || "ilan";
  return `${formatCount(site.llmsListingCount)} ${label}`;
}

function statusCell(status: number) {
  return status ? String(status) : "yok";
}

function robotsCell(robots: string, status: number) {
  if (!status) return "okunamadı";
  return robots || "belirtilmedi";
}

export function seoGeoReportSubject(audit: SeoGeoAudit) {
  const day = audit.ranAt.split(" ").slice(0, 3).join(" ");
  return `SEO + GEO raporu — ${day}`;
}

function findingRows(findings: SeoGeoFinding[]) {
  return findings
    .map(
      (finding) => `<tr>
        <td>${escapeHtml(finding.severity === "yuksek" ? "Yüksek" : finding.severity === "orta" ? "Orta" : "Bilgi")}</td>
        <td>${escapeHtml(finding.open ? "Açık" : "Kapandı")}</td>
        <td>${escapeHtml(finding.topic)}</td>
        <td>${escapeHtml(finding.evidence)}</td>
        <td>${escapeHtml(finding.change)}</td>
      </tr>`
    )
    .join("");
}

function siteRows(sites: SeoGeoSiteAudit[]) {
  return sites
    .map(
      (site) => `<tr>
        <td>${escapeHtml(site.domain)}</td>
        <td>${formatCount(site.sitemap.total)}</td>
        <td>${formatCount(site.sitemap.turkish)}</td>
        <td>${formatCount(site.sitemap.foreign)}</td>
        <td>${escapeHtml(listingCell(site))}</td>
        <td>${formatCount(site.sitemap.kategori)}</td>
        <td>${formatCount(site.sitemap.rehber)}</td>
        <td>${formatCount(site.sitemap.tema)}</td>
        <td>${formatCount(site.sitemap.blog)}</td>
      </tr>`
    )
    .join("");
}

function homeRows(sites: SeoGeoSiteAudit[]) {
  return sites
    .map(
      (site) => `<tr>
        <td>${escapeHtml(site.label)}</td>
        <td>${escapeHtml(site.home.title || site.home.error || "—")}</td>
        <td>${escapeHtml(site.home.h1 || "—")}</td>
        <td>${escapeHtml(site.home.ogTitle || "—")}</td>
      </tr>`
    )
    .join("");
}

function sampleRows(sites: SeoGeoSiteAudit[]) {
  return sites
    .map((site) => {
      const category = site.foreignCategory;
      const guide = site.foreignGuide;
      const loyalty = site.foreignLoyalty;
      return `<tr>
        <td>${escapeHtml(site.label)}</td>
        <td>${escapeHtml(robotsCell(category?.robots ?? "", category?.status ?? 0))}<br>${escapeHtml(category?.title || "—")}</td>
        <td>${escapeHtml(robotsCell(guide?.robots ?? "", guide?.status ?? 0))}<br>${escapeHtml(guide?.title || "—")}</td>
        <td>${escapeHtml(robotsCell(loyalty?.robots ?? "", loyalty?.status ?? 0))}</td>
        <td>${escapeHtml(site.home.searchActionTarget || "yok")}</td>
      </tr>`;
    })
    .join("");
}

export function buildSeoGeoReportHtml(audit: SeoGeoAudit) {
  const openCount = audit.findings.filter((finding) => finding.open).length;
  const descriptions = audit.sites
    .map((site) => site.home.description)
    .filter(Boolean);
  const shared = descriptions[0] ?? "";
  return `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111827;">
    <p><strong>Dört sitenin SEO ve GEO incelemesi</strong></p>
    <p>Tatildeyiz, Balayı Villacısı, Tatil Villacısı ve Glamping Turkey aynı Bont yayını.
    GEO burada üretken arama (Google AI, ChatGPT, Perplexity) için alıntılanabilir kimlik demek.
    Tarama: ${escapeHtml(audit.ranAt)}. Açık madde: ${openCount}. Sitemap’teki yabancı dil payı: %${audit.foreignSharePercent}.</p>
    <p>Dört ana sayfa aynı açıklamayı kullanıyorsa arama motoru ve yapay zeka tek kaynaktan alıntı seçer; diğer markalar gürültü kalır.</p>
    <p><strong>Ortak açıklama</strong><br>${escapeHtml(shared || "Bu taramada ortak açıklama okunamadı.")}</p>
    <p><strong>Canlı envanter</strong></p>
    <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;">
      <thead>
        <tr>
          <th>Site</th><th>Sitemap</th><th>Türkçe</th><th>Yabancı dil</th><th>İlan</th>
          <th>Kategori</th><th>Rehber</th><th>Tema</th><th>Blog</th>
        </tr>
      </thead>
      <tbody>${siteRows(audit.sites)}</tbody>
    </table>
    <p><strong>Ana sayfa kimliği</strong></p>
    <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;">
      <thead><tr><th>Site</th><th>Belge başlığı</th><th>H1</th><th>OG başlığı</th></tr></thead>
      <tbody>${homeRows(audit.sites)}</tbody>
    </table>
    <p><strong>Yabancı dil örnekleri ve arama eylemi</strong></p>
    <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;">
      <thead><tr><th>Site</th><th>/en kategori</th><th>/en Kalkan rehberi</th><th>/en sadakat</th><th>SearchAction</th></tr></thead>
      <tbody>${sampleRows(audit.sites)}</tbody>
    </table>
    <p><strong>Geliştirilmesi gerekenler</strong></p>
    <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;">
      <thead><tr><th>Öncelik</th><th>Durum</th><th>Konu</th><th>Kanıt</th><th>Ne değişmeli</th></tr></thead>
      <tbody>${findingRows(audit.findings)}</tbody>
    </table>
    <p><strong>Durması gerekenler</strong><br>
    robots.txt büyük arama ve yapay zeka botlarına açık: ${audit.sites.map((site) => `${escapeHtml(site.label)} ${site.aiCrawlersAllowed ? "açık" : "eksik"}`).join(", ")}.
    Keşif adresleri: ${audit.sites
      .map((site) => {
        const bits = [
          `llms ${statusCell(site.llmsStatus)}`,
          ...site.discovery.map((item) => `${item.path} ${statusCell(item.status)}`),
        ];
        return `${escapeHtml(site.label)} (${bits.join(", ")})`;
      })
      .join("; ")}.
    Kanonik adres hostun kendisi. Villa sayfasında VacationRental, kategori ve rehberde FAQPage beklenir.</p>
    <p>Bu rapor her Pazartesi 07:00 Europe/Istanbul’da yeniden taranıp bu adrese gönderilir.</p>
    <p>Bilgilerinize<br><strong>BONT</strong></p>
  </div>`;
}

export function buildSeoGeoReportText(audit: SeoGeoAudit) {
  const lines = [
    "Dört sitenin SEO ve GEO incelemesi",
    `Tarama: ${audit.ranAt}`,
    `Yabancı dil sitemap payı: %${audit.foreignSharePercent}`,
    "",
    "Envanter",
  ];
  for (const site of audit.sites) {
    lines.push(
      `${site.domain}: sitemap ${site.sitemap.total}, TR ${site.sitemap.turkish}, yabancı ${site.sitemap.foreign}, ilan ${listingCell(site)}, kategori ${site.sitemap.kategori}, rehber ${site.sitemap.rehber}, tema ${site.sitemap.tema}, blog ${site.sitemap.blog}`
    );
    lines.push(`  başlık: ${site.home.title || "—"}`);
    lines.push(`  H1: ${site.home.h1 || "—"}`);
    lines.push(`  açıklama: ${site.home.description || "—"}`);
  }
  lines.push("", "Geliştirilmesi gerekenler");
  for (const finding of audit.findings) {
    lines.push(
      `[${finding.open ? "AÇIK" : "KAPANDI"}] ${finding.topic}: ${finding.evidence} ${finding.change}`
    );
  }
  lines.push("", "Bu rapor her Pazartesi 07:00 Europe/Istanbul’da yenilenir.", "BONT");
  return lines.join("\n");
}

export async function runSeoGeoWeeklyReport(options?: {
  dryRun?: boolean;
  now?: Date;
}): Promise<SeoGeoReportResult> {
  const audit = await runSeoGeoAudit(options?.now);
  const subject = seoGeoReportSubject(audit);
  const openCount = audit.findings.filter((finding) => finding.open).length;
  if (options?.dryRun) {
    console.log(buildSeoGeoReportText(audit));
    return {
      ok: true,
      emailSent: false,
      to: SEO_GEO_REPORT_EMAIL,
      subject,
      ranAt: audit.ranAt,
      openCount,
      foreignSharePercent: audit.foreignSharePercent,
      message: "dry-run",
    };
  }

  try {
    const company = await getCompanySettings();
    await sendCompanyMail(company, {
      to: SEO_GEO_REPORT_EMAIL,
      subject,
      text: buildSeoGeoReportText(audit),
      html: buildSeoGeoReportHtml(audit),
      bcc: "",
    });
    return {
      ok: true,
      emailSent: true,
      to: SEO_GEO_REPORT_EMAIL,
      subject,
      ranAt: audit.ranAt,
      openCount,
      foreignSharePercent: audit.foreignSharePercent,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "E-posta gönderilemedi";
    console.error("[seo-geo-report]", error);
    return {
      ok: false,
      emailSent: false,
      to: SEO_GEO_REPORT_EMAIL,
      subject,
      ranAt: audit.ranAt,
      openCount,
      foreignSharePercent: audit.foreignSharePercent,
      message,
    };
  }
}
