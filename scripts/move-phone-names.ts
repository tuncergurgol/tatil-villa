import { prisma } from "../lib/db";
import {
  mergeAllDuplicateCustomers,
  movePhoneNamesToPhoneField,
} from "../lib/customer-crm";

async function main() {
  const merged = await mergeAllDuplicateCustomers();
  console.log(`groups ${merged.groups} removed ${merged.removed}`);
  const result = await movePhoneNamesToPhoneField();
  console.log(`seen ${result.seen} moved ${result.moved} merged ${result.merged}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : "move failed");
    await prisma.$disconnect();
    process.exit(1);
  });
