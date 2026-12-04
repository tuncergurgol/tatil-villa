import { prisma } from "../lib/db";
import { mergeAllDuplicateCustomers } from "../lib/customer-crm";

async function main() {
  const result = await mergeAllDuplicateCustomers();
  console.log(`groups ${result.groups} removed ${result.removed}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : "merge failed");
    await prisma.$disconnect();
    process.exit(1);
  });
