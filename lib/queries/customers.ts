import { Prisma, type LoyaltyTier } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCustomerContactChannelsForPicker } from "@/lib/queries/customer-contact-channels";
import {
  resolveCustomerLoyaltyTier,
  resolveCustomerStayCount,
} from "@/lib/customer-loyalty";

const customerSelect = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  active: true,
  blacklisted: true,
  createdAt: true,
  updatedAt: true,
  firstContactAt: true,
  contactChannelId: true,
  contactChannel: {
    select: {
      id: true,
      name: true,
    },
  },
  tags: {
    select: {
      assignedAt: true,
      tag: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: { assignedAt: "asc" },
  },
  memberAccount: {
    select: {
      id: true,
      loyaltyTier: true,
      inviteCode: true,
      completedStays: true,
      couponBalance: true,
    },
  },
} as const;

export type CustomerListLoyaltyFilter = "all" | "none" | LoyaltyTier;
export type CustomerListStatusFilter = "all" | "active" | "passive";
export type CustomerListColumnStatus = "" | "active" | "passive" | "blacklist";

export type CustomerListQuery = {
  search?: string;
  status?: CustomerListStatusFilter;
  loyalty?: CustomerListLoyaltyFilter;
  name?: string;
  phone?: string;
  email?: string;
  channelId?: string;
  tagId?: string;
  date?: string;
  columnStatus?: CustomerListColumnStatus;
  page?: number;
  pageSize?: number;
};

export type CustomerFilterOption = { id: string; name: string };

const TAG_STAYS_CTE = Prisma.sql`
tag_stays AS (
  SELECT ctc."customerId" AS customer_id,
    CASE
      WHEN COUNT(DISTINCT y.yr) FILTER (WHERE y.yr IS NOT NULL) > 0
        THEN COUNT(DISTINCT y.yr) FILTER (WHERE y.yr IS NOT NULL)
      WHEN BOOL_OR(position('KONAKLAMA' IN upper(t.name)) > 0) THEN 1
      ELSE 0
    END::int AS seasons
  FROM "CustomerTagOnCustomer" ctc
  JOIN "CustomerTag" t ON t.id = ctc."tagId"
  LEFT JOIN LATERAL (
    SELECT (regexp_match(
      t.name,
      '(?:^|[^0-9])(20(?:1[8-9]|2[0-6]))(?:[^0-9]|$)'
    ))[1] AS yr
  ) y ON true
  GROUP BY ctc."customerId"
),
booking_counts AS (
  SELECT "customerId" AS customer_id, COUNT(*)::int AS cnt
  FROM "Booking"
  WHERE status = 'CONFIRMED' AND "customerId" IS NOT NULL
  GROUP BY "customerId"
)`;

function likeTerm(value: string) {
  return `%${value.trim().replace(/[%_\\]/g, "\\$&")}%`;
}

function phoneDigits(value: string) {
  return value.replace(/\D/g, "");
}

function loyaltyPredicate(loyalty: CustomerListLoyaltyFilter) {
  const stay = Prisma.sql`GREATEST(COALESCE(b.cnt, 0), COALESCE(ts.seasons, 0))`;
  const hasMember = Prisma.sql`m.id IS NOT NULL`;
  if (loyalty === "none") {
    return Prisma.sql`(${stay}) <= 0 AND NOT (${hasMember})`;
  }
  if (loyalty === "BRONZE") return Prisma.sql`(${hasMember}) AND (${stay}) = 0`;
  if (loyalty === "SILVER") return Prisma.sql`(${stay}) = 1`;
  if (loyalty === "GOLD") return Prisma.sql`(${stay}) = 2`;
  if (loyalty === "PLATINUM") return Prisma.sql`(${stay}) >= 3`;
  return null;
}

function listConditions(query: CustomerListQuery) {
  const conditions: Prisma.Sql[] = [];
  const search = query.search?.trim() ?? "";
  const name = query.name?.trim() ?? "";
  const email = query.email?.trim() ?? "";
  const phone = query.phone?.trim() ?? "";
  const date = query.date?.trim().slice(0, 40) ?? "";
  const channelId = query.channelId?.trim() ?? "";
  const tagId = query.tagId?.trim() ?? "";

  if (query.status === "active" || query.columnStatus === "active") {
    conditions.push(Prisma.sql`c.active = true`);
  }
  if (query.status === "passive" || query.columnStatus === "passive") {
    conditions.push(Prisma.sql`c.active = false`);
  }
  if (query.columnStatus === "blacklist") {
    conditions.push(Prisma.sql`(
      c.blacklisted = true OR EXISTS (
        SELECT 1
        FROM "CustomerTagOnCustomer" blacklist_link
        JOIN "CustomerTag" blacklist_tag ON blacklist_tag.id = blacklist_link."tagId"
        WHERE blacklist_link."customerId" = c.id
          AND blacklist_tag.name = 'KARA LİSTE'
      )
    )`);
  }
  if (name) {
    conditions.push(Prisma.sql`c."fullName" ILIKE ${likeTerm(name)} ESCAPE '\\'`);
  }
  if (email) {
    conditions.push(Prisma.sql`c.email ILIKE ${likeTerm(email)} ESCAPE '\\'`);
  }
  if (phone) {
    const digits = phoneDigits(phone);
    if (digits.length >= 6) {
      conditions.push(Prisma.sql`(
        c.phone ILIKE ${likeTerm(phone)} ESCAPE '\\'
        OR regexp_replace(c.phone, '[^0-9]', '', 'g') LIKE ${`%${digits}%`}
      )`);
    } else {
      conditions.push(Prisma.sql`c.phone ILIKE ${likeTerm(phone)} ESCAPE '\\'`);
    }
  }
  if (search) {
    const digits = phoneDigits(search);
    const phoneMatch =
      digits.length >= 6
        ? Prisma.sql`OR regexp_replace(c.phone, '[^0-9]', '', 'g') LIKE ${`%${digits}%`}`
        : Prisma.empty;
    conditions.push(Prisma.sql`(
      c."fullName" ILIKE ${likeTerm(search)} ESCAPE '\\'
      OR c.email ILIKE ${likeTerm(search)} ESCAPE '\\'
      OR c.phone ILIKE ${likeTerm(search)} ESCAPE '\\'
      ${phoneMatch}
    )`);
  }
  if (channelId) {
    conditions.push(Prisma.sql`c."contactChannelId" = ${channelId}`);
  }
  if (tagId) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "CustomerTagOnCustomer" tag_link
      WHERE tag_link."customerId" = c.id AND tag_link."tagId" = ${tagId}
    )`);
  }
  if (date) {
    const term = likeTerm(date);
    conditions.push(Prisma.sql`(
      to_char(
        COALESCE(c."firstContactAt", c."createdAt") AT TIME ZONE 'Europe/Istanbul',
        'DD.MM.YYYY HH24:MI'
      ) ILIKE ${term} ESCAPE '\\'
      OR to_char(c."updatedAt" AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY') ILIKE ${term} ESCAPE '\\'
      OR to_char(c."updatedAt" AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') ILIKE ${term} ESCAPE '\\'
    )`);
  }

  const loyalty = loyaltyPredicate(query.loyalty ?? "all");
  if (loyalty) conditions.push(loyalty);
  return conditions;
}

function listFrom(loyalty: CustomerListLoyaltyFilter) {
  if (loyalty === "all") return Prisma.sql`FROM "Customer" c`;
  return Prisma.sql`
    FROM "Customer" c
    LEFT JOIN "MemberAccount" m ON m."customerId" = c.id
    LEFT JOIN booking_counts b ON b.customer_id = c.id
    LEFT JOIN tag_stays ts ON ts.customer_id = c.id
  `;
}

async function enrichCustomerPage(ids: string[]) {
  if (ids.length === 0) return [];
  const [customers, stayRows] = await Promise.all([
    prisma.customer.findMany({
      where: { id: { in: ids } },
      select: customerSelect,
    }),
    prisma.booking.groupBy({
      by: ["customerId"],
      where: {
        status: "CONFIRMED",
        customerId: { in: ids },
      },
      _count: { _all: true },
    }),
  ]);
  const stayByCustomer = new Map<string, number>();
  for (const row of stayRows) {
    if (!row.customerId) continue;
    stayByCustomer.set(row.customerId, row._count._all);
  }
  const byId = new Map(customers.map((customer) => [customer.id, customer]));
  return ids.flatMap((id) => {
    const customer = byId.get(id);
    if (!customer) return [];
    const stayCount = resolveCustomerStayCount({
      bookingCount: stayByCustomer.get(customer.id) ?? 0,
      tags: customer.tags.map((entry) => entry.tag),
    });
    return [
      {
        ...customer,
        stayCount,
        loyaltyTier: resolveCustomerLoyaltyTier(stayCount),
      },
    ];
  });
}

export async function getCustomerFilterCatalogs() {
  const [contactChannels, filterChannels, filterTags] = await Promise.all([
    getCustomerContactChannelsForPicker(),
    prisma.customerContactChannel.findMany({
      where: { customers: { some: {} } },
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.customerTag.findMany({
      where: { customers: { some: {} } },
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  return { contactChannels, filterChannels, filterTags };
}

export async function searchCustomerList(input: CustomerListQuery = {}) {
  const pageSize = Math.min(20000, Math.max(1, input.pageSize ?? 10));
  const page = Math.max(1, input.page ?? 1);
  const loyalty = input.loyalty ?? "all";
  const conditions = listConditions(input);
  const whereSql = conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
    : Prisma.empty;
  const withSql = loyalty === "all" ? Prisma.empty : Prisma.sql`WITH ${TAG_STAYS_CTE}`;
  const fromSql = listFrom(loyalty);
  const offset = (page - 1) * pageSize;

  const [countRows, idRows] = await Promise.all([
    prisma.$queryRaw<Array<{ total: number }>>`
      ${withSql}
      SELECT COUNT(*)::int AS total
      ${fromSql}
      ${whereSql}
    `,
    prisma.$queryRaw<Array<{ id: string }>>`
      ${withSql}
      SELECT c.id
      ${fromSql}
      ${whereSql}
      ORDER BY c."fullName" ASC, c."createdAt" DESC
      LIMIT ${pageSize}
      OFFSET ${offset}
    `,
  ]);

  const customers = await enrichCustomerPage(idRows.map((row) => row.id));
  return {
    customers,
    total: countRows[0]?.total ?? 0,
    page,
    pageSize,
  };
}

export async function getCustomerListData() {
  const [page, catalogs] = await Promise.all([
    searchCustomerList({ page: 1, pageSize: 10 }),
    getCustomerFilterCatalogs(),
  ]);
  return { ...page, ...catalogs };
}

export type CustomerListItem = Awaited<
  ReturnType<typeof searchCustomerList>
>["customers"][number];
