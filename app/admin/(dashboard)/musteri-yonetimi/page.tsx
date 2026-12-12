import CustomerManagement from "@/components/admin/customers/CustomerManagement";
import { getCustomerListData } from "@/lib/queries/customers";

export const dynamic = "force-dynamic";

export default async function MusteriYonetimiPage() {
  const data = await getCustomerListData();

  return (
    <CustomerManagement
      customers={data.customers}
      total={data.total}
      contactChannels={data.contactChannels}
      filterChannels={data.filterChannels}
      filterTags={data.filterTags}
    />
  );
}
