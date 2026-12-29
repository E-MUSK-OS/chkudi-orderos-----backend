import "dotenv/config";
import crypto from "crypto";
import bcrypt from "bcrypt";
import prisma from "../src/config/prisma.js";

async function main() {
  // 1. Safely add MASTER_ADMIN to Role enum without dropping any tables
  await prisma.$executeRawUnsafe(
    `ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MASTER_ADMIN'`
  );

  // 2. Safely add SaaS plan columns to User table without data loss
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "User"
      ADD COLUMN IF NOT EXISTS "planName" TEXT DEFAULT 'Free',
      ADD COLUMN IF NOT EXISTS "planExpiresAt" TIMESTAMP(3),
      ADD COLUMN IF NOT EXISTS "maxUsers" INTEGER,
      ADD COLUMN IF NOT EXISTS "maxWarehouses" INTEGER
  `);

  // 3. Seed or update the single MASTER_ADMIN account
  const email = "info@netuorderos.io";
  const fullName = "NetuOrderOS";
  const username = "netuorderos_master";
  const hashedPassword = await bcrypt.hash("NetuOrderOS$0107", 10);

  const existing = await prisma.$queryRawUnsafe(
    `SELECT "id" FROM "User" WHERE "email" = $1 LIMIT 1`,
    email
  );

  if (existing.length > 0) {
    await prisma.$executeRawUnsafe(
      `UPDATE "User"
       SET "fullName" = $1,
           "password" = $2,
           "role" = 'MASTER_ADMIN'::"Role",
           "isActive" = true,
           "isVerified" = true,
           "isLocked" = false,
           "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $3`,
      fullName,
      hashedPassword,
      existing[0].id
    );
    console.log(`[seedMasterAdmin] Updated existing MASTER_ADMIN: ${email}`);
  } else {
    const id = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "User" (
         "id", "fullName", "email", "username", "password",
         "role", "isActive", "isVerified", "isLocked",
         "createdAt", "updatedAt"
       ) VALUES (
         $1, $2, $3, $4, $5,
         'MASTER_ADMIN'::"Role", true, true, false,
         CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
       )`,
      id,
      fullName,
      email,
      username,
      hashedPassword
    );
    console.log(`[seedMasterAdmin] Created MASTER_ADMIN: ${email}`);
  }
}

main()
  .catch((err) => {
    console.error("[seedMasterAdmin] Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
