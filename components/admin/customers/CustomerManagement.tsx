"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { LoyaltyTier } from "@prisma/client";
import {
  AdminTablePaginationBar,
  type AdminPageSize,
} from "@/components/admin/AdminTablePagination";
import {
  FileSpreadsheet,
  FileText,
  MessageCirclePlus,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import NewWhatsappMessageModal from "@/components/admin/customer-whatsapp/NewWhatsappMessageModal";
import { deleteCustomer, searchCustomersAction } from "@/app/actions/admin/customers";
import CustomerFormModal from "@/components/admin/customers/CustomerFormModal";
import CustomerStaysModal from "@/components/admin/customers/CustomerStaysModal";
import type { CustomerListItem } from "@/lib/queries/customers";
import { formatStoredTurkishPhoneDisplay } from "@/lib/phone-utils";
import {
  LOYALTY_TIER_META,
  LOYALTY_TIER_ORDER,
} from "@/lib/loyalty-config";

type StatusFilter = "all" | "active" | "passive";
type LoyaltyFilter = "all" | "none" | LoyaltyTier;
type ColumnStatusFilter = "" | "active" | "passive" | "blacklist";

type ContactChannelOption = {
  id: string;
  name: string;
};

interface CustomerManagementProps {
  customers: CustomerListItem[];
  total: number;
  contactChannels: ContactChannelOption[];
  filterChannels: ContactChannelOption[];
  filterTags: ContactChannelOption[];
}

const LOYALTY_FILTER_OPTIONS: { value: LoyaltyFilter; label: string }[] = [
  { value: "all", label: "Üyelik Sınıfı: Tümü" },
  { value: "none", label: "Üye değil" },
  ...LOYALTY_TIER_ORDER.map((tier) => ({
    value: tier as LoyaltyFilter,
    label: LOYALTY_TIER_META[tier].label,
  })),
];

function formatAdminDate(value: Date | string) {
  return new Date(value).toISOString().slice(0, 10);
}

function formatAdminDateTime(value: Date | string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  return date.toLocaleString("tr-TR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isNonMemberCustomer(customer: CustomerListItem) {
  return customer.stayCount <= 0 && !customer.memberAccount;
}

function customerMembershipLabel(customer: CustomerListItem) {
  if (isNonMemberCustomer(customer)) return "Üye değil";
  return LOYALTY_TIER_META[customer.loyaltyTier].label;
}

const columnInputClass =
  "mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium normal-case tracking-normal text-gray-700 outline-none focus:border-teal-300 focus:ring-1 focus:ring-teal-100";

function ColumnFilter({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div>{label}</div>
      {children}
    </div>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        active ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"
      }`}
    >
      {active ? "Aktif" : "Pasif"}
    </span>
  );
}

async function downloadCustomerExcel(
  rows: CustomerListItem[],
  fileName: string
) {
  const XLSX = await import("xlsx");
  const headers = [
    "Ad Soyad",
    "Telefon",
    "E-posta",
    "Üyelik Sınıfı",
    "Konaklama",
    "Kupon Bakiyesi (TL)",
    "İlk Kayıt Kanalı",
    "Etiketler",
    "İlk Kayıt",
    "Güncelleme",
    "Durum",
    "Kara Liste",
  ];
  const sheetRows = [
    headers,
    ...rows.map((customer) => [
      customer.fullName,
      formatStoredTurkishPhoneDisplay(customer.phone),
      customer.email || "",
      customerMembershipLabel(customer),
      customer.stayCount,
      customer.memberAccount?.couponBalance ?? "",
      customer.contactChannel?.name ?? "",
      customer.tags.map((entry) => entry.tag.name).join(", "),
      formatAdminDateTime(customer.firstContactAt ?? customer.createdAt),
      formatAdminDate(customer.updatedAt),
      customer.active ? "Aktif" : "Pasif",
      customer.blacklisted ? "Evet" : "",
    ]),
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(sheetRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Musteriler");
  XLSX.writeFile(workbook, fileName);
}

export default function CustomerManagement({
  customers,
  total,
  contactChannels,
  filterChannels,
  filterTags,
}: CustomerManagementProps) {
  const [rows, setRows] = useState(customers);
  const [totalCount, setTotalCount] = useState(total);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loyaltyFilter, setLoyaltyFilter] = useState<LoyaltyFilter>("all");
  const [colName, setColName] = useState("");
  const [colPhone, setColPhone] = useState("");
  const [colEmail, setColEmail] = useState("");
  const [colChannel, setColChannel] = useState("");
  const [colTag, setColTag] = useState("");
  const [colDate, setColDate] = useState("");
  const [colStatus, setColStatus] = useState<ColumnStatusFilter>("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<AdminPageSize>(10);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerListItem | null>(
    null
  );
  const [staysCustomer, setStaysCustomer] = useState<CustomerListItem | null>(
    null
  );
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingCustomerId, setDeletingCustomerId] = useState<string | null>(null);
  const [isDeleting, startDeleteTransition] = useTransition();
  const [isExporting, startExportTransition] = useTransition();
  const [isSearching, startSearchTransition] = useTransition();
  const skipFirstSearch = useRef(true);

  const columnFiltering = Boolean(
    colName || colPhone || colEmail || colChannel || colTag || colDate || colStatus
  );

  const listQuery = {
    search,
    status: statusFilter,
    loyalty: loyaltyFilter,
    name: colName,
    phone: colPhone,
    email: colEmail,
    channelId: colChannel,
    tagId: colTag,
    date: colDate,
    columnStatus: colStatus,
    page,
    pageSize,
  };

  useEffect(() => {
    if (skipFirstSearch.current) {
      skipFirstSearch.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      startSearchTransition(async () => {
        const result = await searchCustomersAction(listQuery);
        const maxPage = Math.max(1, Math.ceil(result.total / pageSize));
        if (page > maxPage) {
          setPage(maxPage);
          return;
        }
        setRows(result.customers);
        setTotalCount(result.total);
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [
    colChannel,
    colDate,
    colEmail,
    colName,
    colPhone,
    colStatus,
    colTag,
    loyaltyFilter,
    page,
    pageSize,
    search,
    statusFilter,
  ]);

  function clearColumnFilters() {
    setColName("");
    setColPhone("");
    setColEmail("");
    setColChannel("");
    setColTag("");
    setColDate("");
    setColStatus("");
    setPage(1);
  }

  async function reloadList() {
    const result = await searchCustomersAction(listQuery);
    setRows(result.customers);
    setTotalCount(result.total);
  }

  function handleDeleteCustomer(customer: CustomerListItem) {
    if (
      !window.confirm(
        `"${customer.fullName}" müşteri kaydını silmek istiyor musunuz?`
      )
    ) {
      return;
    }

    setDeleteError(null);
    setDeletingCustomerId(customer.id);
    startDeleteTransition(async () => {
      const result = await deleteCustomer(customer.id);
      setDeletingCustomerId(null);

      if (result.error) {
        setDeleteError(result.error);
        return;
      }

      if (editingCustomer?.id === customer.id) {
        setEditingCustomer(null);
      }
      await reloadList();
    });
  }

  function handleExportExcel() {
    if (totalCount === 0) {
      window.alert("Filtreye uygun kayıt bulunamadı.");
      return;
    }

    startExportTransition(async () => {
      try {
        const result = await searchCustomersAction({
          ...listQuery,
          page: 1,
          pageSize: totalCount,
        });
        const stamp = new Date().toISOString().slice(0, 10);
        await downloadCustomerExcel(
          result.customers,
          `musteri-listesi-${stamp}.xlsx`
        );
      } catch {
        window.alert("Excel raporu indirilemedi.");
      }
    });
  }

  return (
    <div className="flex h-[calc(100dvh-3rem)] w-full flex-col overflow-hidden lg:h-[calc(100dvh-4rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="shrink-0 border-b border-gray-100 bg-white px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-w-[180px] items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <FileText className="h-5 w-5" />
              </div>
              <h1 className="text-lg font-bold text-gray-900">Müşteri Listesi</h1>
            </div>

            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Ad Soyad, E-posta, Telefon ile Ara..."
                className="w-full rounded-xl border border-gray-200 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-teal-300 focus:ring-2 focus:ring-teal-100"
              />
            </div>

            <div className="flex rounded-xl border border-gray-200 p-1">
              {(
                [
                  ["active", "Aktif"],
                  ["passive", "Pasif"],
                  ["all", "Tümü"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(value);
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    statusFilter === value
                      ? "bg-teal-600 text-white"
                      : "text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap rounded-xl border border-gray-200 p-1">
              {LOYALTY_FILTER_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setLoyaltyFilter(value);
                    setPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    loyaltyFilter === value
                      ? "bg-amber-600 text-white"
                      : "text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isExporting}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              {isExporting ? "Hazırlanıyor..." : "Excel"}
            </button>

            <button
              type="button"
              onClick={() => {
                setWhatsappPhone("");
                setWhatsappOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              <MessageCirclePlus className="h-4 w-4" />
              Yeni Mesaj
            </button>

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Yeni Kayıt
            </button>
          </div>

          {deleteError ? (
            <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {deleteError}
            </p>
          ) : null}
        </div>

        <div className="hidden shrink-0 grid-cols-[48px_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,0.9fr)_118px_108px] items-start gap-3 border-b border-gray-100 bg-gray-50/80 px-5 py-3 text-sm font-medium text-gray-500 xl:grid">
          <div className="pt-1">#</div>
          <ColumnFilter label="Ad Soyad">
            <input
              value={colName}
              onChange={(event) => {
                setColName(event.target.value);
                setPage(1);
              }}
              placeholder="Ad"
              className={columnInputClass}
            />
          </ColumnFilter>
          <ColumnFilter label="Telefon">
            <input
              value={colPhone}
              onChange={(event) => {
                setColPhone(event.target.value);
                setPage(1);
              }}
              placeholder="Numara"
              className={columnInputClass}
            />
          </ColumnFilter>
          <ColumnFilter label="E-posta">
            <input
              value={colEmail}
              onChange={(event) => {
                setColEmail(event.target.value);
                setPage(1);
              }}
              placeholder="E-posta"
              className={columnInputClass}
            />
          </ColumnFilter>
          <ColumnFilter label="Üyelik Sınıfı">
            <select
              value={loyaltyFilter}
              onChange={(event) => {
                setLoyaltyFilter(event.target.value as LoyaltyFilter);
                setPage(1);
              }}
              className={columnInputClass}
            >
              {LOYALTY_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.value === "all" ? "Tümü" : option.label}
                </option>
              ))}
            </select>
          </ColumnFilter>
          <ColumnFilter label="İlk Kayıt Kanalı">
            <select
              value={colChannel}
              onChange={(event) => {
                setColChannel(event.target.value);
                setPage(1);
              }}
              className={columnInputClass}
            >
              <option value="">Tümü</option>
              {filterChannels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.name}
                </option>
              ))}
            </select>
          </ColumnFilter>
          <ColumnFilter label="Etiketler">
            <select
              value={colTag}
              onChange={(event) => {
                setColTag(event.target.value);
                setPage(1);
              }}
              className={columnInputClass}
            >
              <option value="">Tümü</option>
              {filterTags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </ColumnFilter>
          <ColumnFilter label="İlk Kayıt / Güncelleme">
            <input
              value={colDate}
              onChange={(event) => {
                setColDate(event.target.value);
                setPage(1);
              }}
              placeholder="Tarih"
              className={columnInputClass}
            />
          </ColumnFilter>
          <ColumnFilter label="Durum">
            <select
              value={colStatus}
              onChange={(event) => {
                setColStatus(event.target.value as ColumnStatusFilter);
                setPage(1);
              }}
              className={columnInputClass}
            >
              <option value="">Tümü</option>
              <option value="active">Aktif</option>
              <option value="passive">Pasif</option>
              <option value="blacklist">Kara liste</option>
            </select>
          </ColumnFilter>
          <div className="pt-1 text-right">
            <div>İşlem</div>
            {columnFiltering ? (
              <button
                type="button"
                onClick={clearColumnFilters}
                className="mt-1 text-xs font-semibold normal-case tracking-normal text-teal-700 hover:text-teal-900"
              >
                Temizle
              </button>
            ) : null}
          </div>
        </div>

        <div
          className={`min-h-0 flex-1 overflow-y-auto ${isSearching ? "opacity-60" : ""}`}
        >
          {rows.length > 0 ? (
            rows.map((customer, index) => (
              <div
                key={customer.id}
                className="grid gap-3 border-b border-gray-100 px-5 py-4 last:border-0 xl:grid-cols-[48px_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,0.9fr)_118px_108px] xl:items-center xl:gap-3"
              >
                <div className="text-sm font-semibold text-gray-500">
                  {(page - 1) * pageSize + index + 1}
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    Ad Soyad
                  </span>
                  <p className="font-semibold text-gray-900">{customer.fullName}</p>
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    Telefon
                  </span>
                  <p className="text-sm text-gray-700">
                    {formatStoredTurkishPhoneDisplay(customer.phone)}
                  </p>
                </div>

                <div className="min-w-0">
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    E-posta
                  </span>
                  <p className="truncate text-sm text-gray-700">
                    {customer.email || "-"}
                  </p>
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    Üyelik Sınıfı
                  </span>
                  {isNonMemberCustomer(customer) ? (
                    <p className="text-sm text-gray-400">Üye değil</p>
                  ) : (
                    <div className="text-sm text-gray-700">
                      <p className="font-semibold text-teal-700">
                        {LOYALTY_TIER_META[customer.loyaltyTier].emoji}{" "}
                        {LOYALTY_TIER_META[customer.loyaltyTier].label}
                      </p>
                      <p className="text-xs text-gray-500">
                        {customer.stayCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => setStaysCustomer(customer)}
                            className="font-medium text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-900"
                          >
                            {customer.stayCount} konaklama
                          </button>
                        ) : (
                          <span>{customer.stayCount} konaklama</span>
                        )}
                        {customer.memberAccount
                          ? ` · ${customer.memberAccount.couponBalance.toLocaleString("tr-TR")} TL`
                          : ""}
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    İlk Kayıt Kanalı
                  </span>
                  <p className="text-sm text-gray-700">
                    {customer.contactChannel?.name ?? "-"}
                  </p>
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    Etiketler
                  </span>
                  {customer.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {customer.tags.map((entry) => (
                        <span
                          key={entry.tag.id}
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                            entry.tag.name === "KARA LİSTE"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-sky-100 text-sky-800"
                          }`}
                        >
                          {entry.tag.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400">-</p>
                  )}
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    İlk Kayıt / Güncelleme
                  </span>
                  <div className="text-sm text-gray-700">
                    <p>{formatAdminDateTime(customer.firstContactAt ?? customer.createdAt)}</p>
                    <p className="text-gray-500">
                      {formatAdminDate(customer.updatedAt)}
                    </p>
                  </div>
                </div>

                <div>
                  <span className="text-xs font-medium text-gray-400 xl:hidden">
                    Durum
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    <StatusBadge active={customer.active} />
                    {customer.blacklisted ||
                    customer.tags.some((entry) => entry.tag.name === "KARA LİSTE") ? (
                      <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
                        Kara liste
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setWhatsappPhone(customer.phone ?? "");
                      setWhatsappOpen(true);
                    }}
                    className="rounded-full border border-emerald-200 p-2 text-emerald-700 hover:bg-emerald-50"
                    aria-label="Yeni Mesaj"
                    title="Yeni Mesaj"
                  >
                    <MessageCirclePlus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCustomer(customer)}
                    className="rounded-full border border-gray-200 p-2 text-gray-500 hover:bg-gray-50 hover:text-gray-800"
                    aria-label="Düzenle"
                    title="Düzenle"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomer(customer)}
                    disabled={isDeleting && deletingCustomerId === customer.id}
                    className="rounded-full border border-gray-200 p-2 text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                    aria-label="Sil"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="px-5 py-16 text-center text-sm text-gray-400">
              {isSearching
                ? "Müşteriler yükleniyor..."
                : "Arama kriterlerine uygun müşteri bulunamadı."}
            </div>
          )}
        </div>

        <AdminTablePaginationBar
          page={page}
          totalItems={totalCount}
          visibleCount={rows.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {createOpen ? (
        <CustomerFormModal
          contactChannels={contactChannels}
          onClose={() => {
            setCreateOpen(false);
            void reloadList();
          }}
        />
      ) : null}
      {editingCustomer ? (
        <CustomerFormModal
          customer={editingCustomer}
          contactChannels={contactChannels}
          onClose={() => {
            setEditingCustomer(null);
            void reloadList();
          }}
        />
      ) : null}
      {staysCustomer ? (
        <CustomerStaysModal
          customerId={staysCustomer.id}
          customerName={staysCustomer.fullName}
          onClose={() => setStaysCustomer(null)}
        />
      ) : null}
      <NewWhatsappMessageModal
        open={whatsappOpen}
        initialPhone={whatsappPhone}
        onClose={() => {
          setWhatsappOpen(false);
          setWhatsappPhone("");
        }}
      />
    </div>
  );
}
