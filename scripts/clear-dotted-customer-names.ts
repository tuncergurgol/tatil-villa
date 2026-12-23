import { prisma } from "../lib/db";
import { clearDottedCustomerNames } from "../lib/customer-crm";

async function main() {
  const result = await clearDottedCustomerNames();
  console.log(`cleared ${result.cleared}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : "clear failed");
    await prisma.$disconnect();
    process.exit(1);
  });
