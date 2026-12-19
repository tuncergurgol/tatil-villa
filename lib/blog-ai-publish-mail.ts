import { prisma } from "@/lib/db";
import { sendCompanyMail } from "@/lib/email";
import { getCompanySettings } from "@/lib/queries/company-settings";

export const BLOG_AI_NOTIFY_EMAIL = "tuncer@tatildeyiz.com.tr";

const PUBLIC_BLOG_ORIGINS = [
  "https://www.tatildeyiz.com.tr",
  "https://www.balayivillacisi.com",
  "https://www.tatilvillacisi.com",
  "https://www.glampingturkey.com",
] as const;

export type BlogAiPublishedNotice = {
  title: string;
  slug: string;
  excerpt: string;
  published: boolean;
  publishedAt: Date | null;
};

export type WaitingBlogTopic = {
  topic: string;
  status: "PENDING" | "FAILED";
  errorMessage: string;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function publicBlogUrls(slug: string) {
  return PUBLIC_BLOG_ORIGINS.map((origin) => `${origin}/blog/${slug}`);
}

function formatWhen(value: Date | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(value);
}

function statusLabel(status: WaitingBlogTopic["status"]) {
  return status === "FAILED" ? "Hatalı, yeniden denenecek" : "Sırada";
}

export async function listWaitingBlogAiTopics(): Promise<WaitingBlogTopic[]> {
  const rows = await prisma.blogAiTopic.findMany({
    where: { status: { in: ["PENDING", "FAILED"] } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { topic: true, status: true, errorMessage: true },
  });
  return rows
    .filter((row): row is WaitingBlogTopic => row.status === "PENDING" || row.status === "FAILED")
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "PENDING" ? -1 : 1;
      return 0;
    });
}

function publishedBlocks(posts: BlogAiPublishedNotice[]) {
  return posts
    .map((post) => {
      const links = publicBlogUrls(post.slug)
        .map((url) => `<li><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></li>`)
        .join("");
      const state = post.published ? "Yayında" : "Taslak kaydedildi, henüz yayında değil";
      return `<p><strong>${escapeHtml(post.title)}</strong><br>
        ${escapeHtml(state)} · ${escapeHtml(formatWhen(post.publishedAt))}</p>
        ${post.excerpt ? `<p>${escapeHtml(post.excerpt)}</p>` : ""}
        <ul>${links}</ul>`;
    })
    .join("");
}

function queueRows(queue: WaitingBlogTopic[]) {
  if (queue.length === 0) {
    return `<p>Sırada bekleyen konu yok.</p>`;
  }
  const rows = queue
    .map(
      (item, index) => `<tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(item.topic)}</td>
        <td>${escapeHtml(statusLabel(item.status))}${
          item.status === "FAILED" && item.errorMessage
            ? `<br>${escapeHtml(item.errorMessage)}`
            : ""
        }</td>
      </tr>`
    )
    .join("");
  return `<p>Sırada bekleyen: ${queue.length}</p>
    <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;">
      <thead><tr><th>#</th><th>Konu</th><th>Durum</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

export function buildBlogAiPublishSubject(posts: BlogAiPublishedNotice[], when = new Date()) {
  const day = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Istanbul",
  }).format(when);
  if (posts.length === 1) return `Blog yayını — ${posts[0]?.title ?? day}`;
  return `Blog yayını — ${posts.length} yazı, ${day}`;
}

export function buildBlogAiPublishHtml(posts: BlogAiPublishedNotice[], queue: WaitingBlogTopic[]) {
  return `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#111827;">
    <p><strong>Yapay zeka blog yayını</strong></p>
    <p>Aşağıdaki yazı yüklendi. Aynı adres yolu dört public sitede açılır.</p>
    ${publishedBlocks(posts)}
    <p><strong>Sırada bekleyen blog konuları</strong></p>
    ${queueRows(queue)}
    <p>Bilgilerinize<br><strong>BONT</strong></p>
  </div>`;
}

export function buildBlogAiPublishText(posts: BlogAiPublishedNotice[], queue: WaitingBlogTopic[]) {
  const lines = ["Yapay zeka blog yayını", ""];
  for (const post of posts) {
    lines.push(post.title);
    lines.push(post.published ? "Yayında" : "Taslak, henüz yayında değil");
    lines.push(formatWhen(post.publishedAt));
    if (post.excerpt) lines.push(post.excerpt);
    for (const url of publicBlogUrls(post.slug)) lines.push(url);
    lines.push("");
  }
  lines.push(`Sırada bekleyen: ${queue.length}`);
  queue.forEach((item, index) => {
    const note = item.status === "FAILED" && item.errorMessage ? ` — ${item.errorMessage}` : "";
    lines.push(`${index + 1}. [${statusLabel(item.status)}] ${item.topic}${note}`);
  });
  lines.push("", "BONT");
  return lines.join("\n");
}

export async function sendBlogAiPublishedMail(posts: BlogAiPublishedNotice[]) {
  if (posts.length === 0) return { emailSent: false as const, queueCount: 0 };
  const queue = await listWaitingBlogAiTopics();
  const company = await getCompanySettings();
  await sendCompanyMail(company, {
    to: BLOG_AI_NOTIFY_EMAIL,
    subject: buildBlogAiPublishSubject(posts),
    text: buildBlogAiPublishText(posts, queue),
    html: buildBlogAiPublishHtml(posts, queue),
    bcc: "",
  });
  return { emailSent: true as const, queueCount: queue.length };
}
