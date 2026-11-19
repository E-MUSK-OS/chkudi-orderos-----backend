import prisma from "../config/prisma.js";

let tableEnsured = false;
export const ensureFlipcartImportTable = async () => {
  if (tableEnsured) return;
  try {
    // 1. Rename table if legacy flipcart_imports exists
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'flipcart_imports'
        ) AND NOT EXISTS (
          SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'FlipcartImports'
        ) THEN
          ALTER TABLE "flipcart_imports" RENAME TO "FlipcartImports";
        END IF;
      END $$;
    `);

    // 2. Ensure FlipcartImports table exists
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "FlipcartImports" (
        "id" TEXT NOT NULL,
        "fsn" TEXT NOT NULL,
        "sku" TEXT NOT NULL,
        "rackAddress" TEXT,
        "userId" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "FlipcartImports_pkey" PRIMARY KEY ("id")
      )
    `);

    // 3. Rename or ensure indexes
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'flipcart_imports_userId_idx') THEN
          ALTER INDEX "flipcart_imports_userId_idx" RENAME TO "FlipcartImports_userId_idx";
        END IF;
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'flipcart_imports_fsn_idx') THEN
          ALTER INDEX "flipcart_imports_fsn_idx" RENAME TO "FlipcartImports_fsn_idx";
        END IF;
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'flipcart_imports_sku_idx') THEN
          ALTER INDEX "flipcart_imports_sku_idx" RENAME TO "FlipcartImports_sku_idx";
        END IF;
      END $$;
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "FlipcartImports_userId_idx" ON "FlipcartImports"("userId")
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "FlipcartImports_fsn_idx" ON "FlipcartImports"("fsn")
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "FlipcartImports_sku_idx" ON "FlipcartImports"("sku")
    `);

    // 4. Rename or ensure foreign key
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flipcart_imports_userId_fkey') THEN
          ALTER TABLE "FlipcartImports" RENAME CONSTRAINT "flipcart_imports_userId_fkey" TO "FlipcartImports_userId_fkey";
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FlipcartImports_userId_fkey'
        ) THEN
          ALTER TABLE "FlipcartImports" ADD CONSTRAINT "FlipcartImports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);

    tableEnsured = true;
  } catch (e) {
    console.error("Notice: ensureFlipcartImportTable check:", e?.message);
  }
};

/**
 * Bulk create Flipcart imports for a user
 */
export const bulkCreateFlipcartImports = async (items) => {
  await ensureFlipcartImportTable();
  return prisma.flipcartImport.createMany({
    data: items,
  });
};

/**
 * Bulk upsert Flipcart imports for a user
 * Deletes old records with the same FSN and inserts new ones
 */
export const bulkUpsertFlipcartImports = async (items, userId) => {
  if (!items || items.length === 0) return { count: 0 };
  await ensureFlipcartImportTable();

  // Deduplicate items by FSN (last one wins)
  const uniqueItemsMap = new Map();
  const itemsWithoutFsn = [];

  for (const item of items) {
    if (item.fsn && item.fsn.trim()) {
      uniqueItemsMap.set(item.fsn.trim().toLowerCase(), item);
    } else {
      itemsWithoutFsn.push(item);
    }
  }

  const finalItems = Array.from(uniqueItemsMap.values());
  const fsnsToLower = Array.from(uniqueItemsMap.keys());

  return prisma.$transaction(
    async (tx) => {
      if (fsnsToLower.length > 0) {
        // Find existing records for this user matching these FSNs
        const existingRecords = await tx.flipcartImport.findMany({
          where: { userId },
          select: { id: true, fsn: true },
        });

        const idsToDelete = existingRecords
          .filter((record) => record.fsn && fsnsToLower.includes(record.fsn.trim().toLowerCase()))
          .map((record) => record.id);

        if (idsToDelete.length > 0) {
          await tx.flipcartImport.deleteMany({
            where: {
              id: { in: idsToDelete },
            },
          });
        }
      }

      const allItemsToCreate = [...finalItems, ...itemsWithoutFsn];
      if (allItemsToCreate.length > 0) {
        const created = await tx.flipcartImport.createMany({
          data: allItemsToCreate,
        });
        return { count: created.count };
      }
      return { count: 0 };
    },
    {
      timeout: 30000,
    }
  );
};

/**
 * Get all Flipcart imports for a user with optional search filtering
 */
export const getFlipcartImports = async ({ userId, search }) => {
  await ensureFlipcartImportTable();
  const userIds = Array.isArray(userId) ? userId : [userId].filter(Boolean);
  const where = {
    ...(userIds.length > 1
      ? { userId: { in: userIds } }
      : userIds.length === 1
      ? { userId: userIds[0] }
      : {}),
    ...(search
      ? {
          OR: [
            { fsn: { contains: search, mode: "insensitive" } },
            { sku: { contains: search, mode: "insensitive" } },
            { rackAddress: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.flipcartImport.findMany({
      where,
      orderBy: { createdAt: "desc" },
    }),
    prisma.flipcartImport.count({ where }),
  ]);

  return { items, total };
};

/**
 * Delete Flipcart import by ID and user ID
 */
export const deleteFlipcartImportById = async (id, userId) => {
  return prisma.flipcartImport.deleteMany({
    where: {
      id,
      userId,
    },
  });
};

/**
 * Update Flipcart import by ID and user ID
 */
export const updateFlipcartImportById = async (id, userId, data) => {
  return prisma.flipcartImport.updateMany({
    where: {
      id,
      userId,
    },
    data,
  });
};

/**
 * Clear all Flipcart imports for user
 */
export const deleteAllFlipcartImportsByUser = async (userId) => {
  return prisma.flipcartImport.deleteMany({
    where: {
      userId,
    },
  });
};

/**
 * Upsert Flipcart import by userId and fsn
 */
export const upsertFlipcartImport = async (
  { userId, fsn, sku, rackAddress },
  tx = prisma
) => {
  await ensureFlipcartImportTable();
  if (!fsn || !fsn.trim()) return null;
  const cleanFsn = fsn.trim();
  const cleanSku = sku ? sku.trim() : "";
  const cleanRack = rackAddress ? rackAddress.trim() : null;

  const existing = await tx.flipcartImport.findFirst({
    where: {
      userId,
      fsn: { equals: cleanFsn, mode: "insensitive" },
    },
  });

  if (existing) {
    return await tx.flipcartImport.update({
      where: { id: existing.id },
      data: {
        sku: cleanSku || existing.sku,
        rackAddress: cleanRack !== null ? cleanRack : existing.rackAddress,
      },
    });
  } else {
    return await tx.flipcartImport.create({
      data: {
        userId,
        fsn: cleanFsn,
        sku: cleanSku,
        rackAddress: cleanRack,
      },
    });
  }
};

/**
 * Fast resolution of batch SKUs across FlipcartImports, Products, and ProductVariants
 */
export const resolveSkusAcrossTables = async (userIds, skus = []) => {
  if (!Array.isArray(skus) || skus.length === 0) return [];
  await ensureFlipcartImportTable();

  const cleanSkus = Array.from(
    new Set(
      skus
        .map((s) => String(s || "").trim())
        .filter((s) => s && s !== "N/A" && s !== "-")
    )
  );
  if (cleanSkus.length === 0) return [];

  const results = [];
  const resolvedSkuSet = new Set();

  // 1. Check FlipcartImports
  try {
    const flipcartMatches = await prisma.flipcartImport.findMany({
      where: {
        userId: { in: userIds },
        OR: [
          { sku: { in: cleanSkus, mode: "insensitive" } },
          { fsn: { in: cleanSkus, mode: "insensitive" } },
        ],
      },
      select: { fsn: true, sku: true, rackAddress: true },
    });

    flipcartMatches.forEach((m) => {
      results.push(m);
      if (m.sku) resolvedSkuSet.add(m.sku.trim().toLowerCase());
      if (m.fsn) resolvedSkuSet.add(m.fsn.trim().toLowerCase());
    });
  } catch (err) {
    console.warn("Notice: resolveSkus across FlipcartImports:", err?.message);
  }

  // 2. Fallback to Products & Variants for any still unresolved
  const remaining = cleanSkus.filter((s) => !resolvedSkuSet.has(s.toLowerCase()));
  if (remaining.length > 0) {
    try {
      const prodMatches = await prisma.product.findMany({
        where: {
          userId: { in: userIds },
          OR: [
            { sku: { in: remaining, mode: "insensitive" } },
            { masterSku: { in: remaining, mode: "insensitive" } },
          ],
        },
        select: { sku: true, masterSku: true, fsn: true, rackAddress: true },
      });

      prodMatches.forEach((p) => {
        results.push({
          sku: p.sku || p.masterSku,
          fsn: p.fsn || "",
          rackAddress: p.rackAddress || "",
        });
        if (p.sku) resolvedSkuSet.add(p.sku.trim().toLowerCase());
        if (p.masterSku) resolvedSkuSet.add(p.masterSku.trim().toLowerCase());
      });
    } catch {}

    const remainingForVariants = remaining.filter((s) => !resolvedSkuSet.has(s.toLowerCase()));
    if (remainingForVariants.length > 0) {
      try {
        const variantMatches = await prisma.productVariant.findMany({
          where: {
            product: { userId: { in: userIds } },
            OR: [
              { sku: { in: remainingForVariants, mode: "insensitive" } },
              { variantSku: { in: remainingForVariants, mode: "insensitive" } },
            ],
          },
          select: { sku: true, variantSku: true, fsnCode: true, rackAddress: true },
        });

        variantMatches.forEach((v) => {
          results.push({
            sku: v.variantSku || v.sku,
            fsn: v.fsnCode || "",
            rackAddress: v.rackAddress || "",
          });
        });
      } catch {}
    }
  }

  return results;
};
