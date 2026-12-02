import Link from "next/link";
import AdminDashboardPanels from "@/components/admin/AdminDashboardPanels";
import DashboardNewBookingCard from "@/components/admin/DashboardNewBookingCard";
import DashboardStatCard from "@/components/admin/DashboardStatCard";
import { getBookingCount } from "@/lib/queries/bookings";
import {
  getDashboardBookingQuickStats,
  getDashboardBookingStatusStats,
  getDashboardIntegrationLeadStats,
  getDashboardPendingGuestReviewCount,
  getDashboardUnansweredCallbackCount,
} from "@/lib/queries/dashboard-stats";
import { getVillaCount } from "@/lib/queries/villas";
import { countCustomerWhatsappUnread } from "@/lib/customer-whatsapp-inbox";
import { Bell, Calendar, Home, MessageCircle, Search } from "lucide-react";

export default async function AdminDashboardPage() {
  const [
    villaCount,
    bookingCount,
    statusStats,
    quickStats,
    unansweredCallbacks,
    integrationLeads,
    pendingGuestReviews,
    unreadWhatsapp,
  ] = await Promise.all([
    getVillaCount(),
    getBookingCount(),
    getDashboardBookingStatusStats(),
    getDashboardBookingQuickStats(),
    getDashboardUnansweredCallbackCount(),
    getDashboardIntegrationLeadStats(),
    getDashboardPendingGuestReviewCount(),
    countCustomerWhatsappUnread(),
  ]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Bont</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/konaklama/uygunluk"
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold tracking-wide text-white transition hover:bg-teal-700"
          >
            <Search className="h-4 w-4" />
            UYGUNLUK ARA
          </Link>
          <Link
            href="/admin/musteri-yonetimi/hatirlatma"
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold tracking-wide text-gray-800 shadow-sm transition hover:bg-gray-50"
          >
            <Bell className="h-4 w-4" />
            HATIRLATICI
          </Link>
        </div>
      </div>
      <p className="mt-1 text-gray-500">Genel bakış</p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <DashboardStatCard
          href="/admin/villalar"
          label="Toplam Villa"
          value={villaCount}
          icon={Home}
          iconWrapClass="bg-teal-100 text-teal-700"
          accentClass="border-teal-100 hover:border-teal-300"
          linkClass="text-teal-700"
        />
        <DashboardStatCard
          href="/admin/rezervasyonlar"
          label="Rezervasyon"
          value={bookingCount}
          icon={Calendar}
          iconWrapClass="bg-blue-100 text-blue-700"
          accentClass="border-blue-100 hover:border-blue-300"
          linkClass="text-blue-700"
        />
        <DashboardNewBookingCard />
        <DashboardStatCard
          href="/admin/musteri-yonetimi/whatsapp"
          label="WhatsApp Mesajları"
          value={unreadWhatsapp}
          icon={MessageCircle}
          iconWrapClass="bg-emerald-100 text-emerald-700"
          accentClass="border-emerald-100 hover:border-emerald-300"
          linkClass="text-emerald-700"
        />
      </div>

      <AdminDashboardPanels
        statusStats={statusStats}
        quickStats={quickStats}
        unansweredCallbacks={unansweredCallbacks}
        integrationLeads={integrationLeads}
        pendingGuestReviews={pendingGuestReviews}
      />
    </div>
  );
}
