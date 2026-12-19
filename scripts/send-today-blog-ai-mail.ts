/**
 * Bugün (Europe/Istanbul) yapay zeka ile yüklenen bloglar için bilgi maili yollar.
 * Çalıştır: npx tsx scripts/send-today-blog-ai-mail.ts
 */
import { prisma } from "../lib/db";
import { sendBlogAiPublishedMail } from "../lib/blog-ai-publish-mail";

function istanbulDayBounds(now = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const start = new Date(`${day}T00:00:00+03:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end, day };
}

async function main() {
  const { start, end, day } = istanbulDayBounds();
  const topics = await prisma.blogAiTopic.findMany({
    where: {
      status: "COMPLETED",
      blogPostId: { not: null },
      generatedAt: { gte: start, lt: end },
    },
    orderBy: { generatedAt: "asc" },
  });
  const ids = topics
    .map((topic) => topic.blogPostId)
    .filter((id): id is string => Boolean(id));
  const posts = ids.length
    ? await prisma.blogPost.findMany({ where: { id: { in: ids } } })
    : [];
  const byId = new Map(posts.map((post) => [post.id, post]));
  const notices = topics.flatMap((topic) => {
    const post = topic.blogPostId ? byId.get(topic.blogPostId) : undefined;
    if (!post) return [];
    return [
      {
        title: post.title,
        slug: post.slug,
        excerpt: post.excerpt,
        published: post.published,
        publishedAt: post.publishedAt ?? topic.generatedAt,
      },
    ];
  });

  if (notices.length === 0) {
    console.log(JSON.stringify({ ok: false, day, emailSent: false, message: "Bugün yüklenen blog yok" }));
    process.exitCode = 1;
    return;
  }

  const result = await sendBlogAiPublishedMail(notices);
  console.log(JSON.stringify({ ok: true, day, count: notices.length, ...result }));
}

void main()
  .catch((error) => {
    console.error("[send-today-blog-ai-mail]", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
