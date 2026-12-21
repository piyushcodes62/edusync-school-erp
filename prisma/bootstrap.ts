import { PrismaClient } from "@prisma/client";
import { bootstrapProductionDatabase } from "../src/lib/seed-safety";

const prisma = new PrismaClient();

async function main() {
  const result = await bootstrapProductionDatabase(prisma, process.env);
  console.log(
    result.adminCreated
      ? `EduSync production bootstrap complete. Initial admin created for ${result.adminEmail}.`
      : "EduSync production bootstrap complete. Existing accounts and settings preserved."
  );
}

main()
  .catch((err) => {
    console.error("Bootstrap error:", err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
