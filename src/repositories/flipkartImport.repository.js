import prisma from "../config/prisma.js";

let tableEnsured = false;
export const ensureFlipkartImportTable = async () => {
  if (tableEnsured) return;
  try {
    // 1. Rename table if legacy flipkart_imports exists
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'flipkart_imports'
        ) AND NOT EXISTS (
          SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'FlipkartImports'
        ) THEN
          ALTER TABLE "flipkart_imports" RENAME TO "FlipkartImports";
        END IF;
      END $$;
    `);

    // 2. Ensure FlipkartImports table exists
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "FlipkartImports" (
        "id" TEXT NOT NULL,
        "fsn" TEXT NOT NULL,
        "sku" TEXT NOT NULL,
        "rackAddress" TEXT,
        "userId" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "FlipkartImports_pkey" PRIMARY KEY ("id")
      )
    `);

    // 3. Rename or ensure indexes
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'flipkart_imports_userId_idx') THEN
          ALTER INDEX "flipkart_imports_userId_idx" RENAME TO "FlipkartImports_userId_idx";
        END IF;
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'flipkart_imports_fsn_idx') THEN
          ALTER INDEX "flipkart_imports_fsn_idx" RENAME TO "FlipkartImports_fsn_idx";
        END IF;
        IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'flipkart_imports_sku_idx') THEN
          ALTER INDEX "flipkart_imports_sku_idx" RENAME TO "FlipkartImports_sku_idx";
        END IF;
      END $$;
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "FlipkartImports_userId_idx" ON "FlipkartImports"("userId")
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "FlipkartImports_fsn_idx" ON "FlipkartImports"("fsn")
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "FlipkartImports_sku_idx" ON "FlipkartImports"("sku")
    `);

    // 4. Rename or ensure foreign key
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flipkart_imports_userId_fkey') THEN
          ALTER TABLE "FlipkartImports" RENAME CONSTRAINT "flipkart_imports_userId_fkey" TO "FlipkartImports_userId_fkey";
        END IF;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FlipkartImports_userId_fkey'
        ) THEN
          ALTER TABLE "FlipkartImports" ADD CONSTRAINT "FlipkartImports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
        END IF;
      END $$;
    `);

    tableEnsured = true;
  } catch (e) {
    console.error("Notice: ensureFlipkartImportTable check:", e?.message);
  }
};

/**
 * Bulk create Flipkart imports for a user
 */
export const bulkCreateFlipkartImports = async (items) => {
  await ensureFlipkartImportTable();
  return prisma.flipkartImport.createMany({
    data: items,
  });
};

/**
 * Bulk upsert Flipkart imports for a user
 * Deletes old records with the same FSN and inserts new ones
 */
export const bulkUpsertFlipkartImports = async (items, userId) => {
  if (!items || items.length === 0) return { count: 0 };
  await ensureFlipkartImportTable();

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
        const existingRecords = await tx.flipkartImport.findMany({
          where: { userId },
          select: { id: true, fsn: true },
        });

        const idsToDelete = existingRecords
          .filter((record) => record.fsn && fsnsToLower.includes(record.fsn.trim().toLowerCase()))
          .map((record) => record.id);

        if (idsToDelete.length > 0) {
          await tx.flipkartImport.deleteMany({
            where: {
              id: { in: idsToDelete },
            },
          });
        }
      }

      const allItemsToCreate = [...finalItems, ...itemsWithoutFsn];
      if (allItemsToCreate.length > 0) {
        const created = await tx.flipkartImport.createMany({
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
 * Get all Flipkart imports for a user with optional search filtering
 */
export const getFlipkartImports = async ({ userId, search }) => {
  await ensureFlipkartImportTable();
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
    prisma.flipkartImport.findMany({
      where,
      orderBy: { createdAt: "desc" },
    }),
    prisma.flipkartImport.count({ where }),
  ]);

  return { items, total };
};

/**
 * Delete Flipkart import by ID and user ID
 */
export const deleteFlipkartImportById = async (id, userId) => {
  return prisma.flipkartImport.deleteMany({
    where: {
      id,
      userId,
    },
  });
};

/**
 * Update Flipkart import by ID and user ID
 */
export const updateFlipkartImportById = async (id, userId, data) => {
  return prisma.flipkartImport.updateMany({
    where: {
      id,
      userId,
    },
    data,
  });
};

/**
 * Clear all Flipkart imports for user
 */
export const deleteAllFlipkartImportsByUser = async (userId) => {
  return prisma.flipkartImport.deleteMany({
    where: {
      userId,
    },
  });
};

/**
 * Upsert Flipkart import by userId and fsn
 */
export const upsertFlipkartImport = async (
  { userId, fsn, sku, rackAddress },
  tx = prisma
) => {
  await ensureFlipkartImportTable();
  if (!fsn || !fsn.trim()) return null;
  const cleanFsn = fsn.trim();
  const cleanSku = sku ? sku.trim() : "";
  const cleanRack = rackAddress ? rackAddress.trim() : null;

  const existing = await tx.flipkartImport.findFirst({
    where: {
      userId,
      fsn: { equals: cleanFsn, mode: "insensitive" },
    },
  });

  if (existing) {
    return await tx.flipkartImport.update({
      where: { id: existing.id },
      data: {
        sku: cleanSku || existing.sku,
        rackAddress: cleanRack !== null ? cleanRack : existing.rackAddress,
      },
    });
  } else {
    return await tx.flipkartImport.create({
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
 * Normalizes tail by converting spaces/underscores to hyphens and lowercasing
 */
export const normalizeSkuTail = (tail) => {
  if (!tail) return "";
  return tail
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .trim();
};

/**
 * Extracts the primary design/style number from an SKU (e.g. "2055", "2076", "2027", "5207", "2045")
 */
export const extractDesignCode = (sku) => {
  if (!sku) return "";
  const str = String(sku).trim().toLowerCase();
  const match = str.match(/(?:^|-)([a-z0-9]*\d+[a-z0-9]*)(?:-|$)/i);
  return match && match[1] ? match[1].trim() : "";
};

/**
 * Extracts invariant design and variant core tail from SKU (strictly 3 tokens: DesignCode - Color - Size)
 * e.g. "Army-Pant-2045-Mahendi-30" -> "2045-mahendi-30"
 * e.g. "2045-Mahendi-30" -> "2045-mahendi-30"
 * e.g. "Button-Pant-2055-Cream-34" -> "2055-cream-34"
 * e.g. "2055-Cream-34" -> "2055-cream-34"
 * e.g. "Shorts-Waffle-2027-Dark Grey-M" -> "2027-dark-grey-m"
 * e.g. "S-Shorts-2027-Dark Grey-M" -> "2027-dark-grey-m"
 */
export const extractCoreTail = (sku) => {
  if (!sku) return "";
  const str = String(sku).trim();
  // 1. Strictly 3 tokens: <DesignCode>-<Color>-<Size>
  const match3 = str.match(/(?:^|-)([a-z0-9]*\d+[a-z0-9]*-[^-]+-[^-]+)$/i);
  if (match3 && match3[1]) {
    return normalizeSkuTail(match3[1]);
  }
  // 2. Fallback for hyphenated colors (e.g. "2027-Off-White-M")
  const matchHyphenColor = str.match(/(?:^|-)([a-z0-9]*\d+[a-z0-9]*-.*-[^-]+)$/i);
  if (matchHyphenColor && matchHyphenColor[1]) {
    return normalizeSkuTail(matchHyphenColor[1]);
  }
  return "";
};

/**
 * Gets safe candidates for an SKU by only stripping prefixes BEFORE the design code.
 * NEVER strips the design code itself (so "2055-Cream-34" will NEVER produce "Cream-34").
 */
export const getSafeSearchCandidates = (sku) => {
  if (!sku) return [];
  const orig = String(sku).trim();
  const candidates = new Set([orig]);
  const designCode = extractDesignCode(orig);

  if (designCode) {
    const idx = orig.toLowerCase().indexOf(designCode.toLowerCase());
    if (idx > 0) {
      const before = orig.substring(0, idx);
      const after = orig.substring(idx);
      const hyphenIdx = before.indexOf("-");
      if (hyphenIdx >= 0) {
        const strippedPrefix = (before.substring(hyphenIdx + 1) + after).trim();
        if (strippedPrefix && strippedPrefix !== orig) {
          candidates.add(strippedPrefix);
        }
      }
      candidates.add(after.trim());
    }
  }

  return Array.from(candidates);
};

/**
 * Bidirectional SKU matching across 4 explicit stages:
 * Stage 1: Direct match (Exact match)
 * Stage 2: DB Prefix match (DB SKU has prefix: e.g. "Button-Pant-2055-Cream-34" matches "2055-Cream-34")
 * Stage 3: Label Prefix match (Label SKU has prefix: e.g. "S-Shorts-2027-Dark Grey-M" matches "Shorts-2027-Dark Grey-M")
 * Stage 4: Middle Type match (Core Invariant Tail)
 *
 * CRITICAL GUARD:
 * If both SKUs contain design style codes (e.g. "2055" vs "2076"), they MUST be identical!
 * "2055-Cream-34" must NEVER match "WO-Pant-2076-Cream-34".
 */
export const isSkuBidirectionalMatch = (skuA, skuB) => {
  const a = (skuA || "").trim().toLowerCase();
  const b = (skuB || "").trim().toLowerCase();
  if (!a || !b) return false;

  // Stage 1: Direct Match (Exact)
  if (a === b) return true;

  // CRITICAL GUARD: If both have design/style codes and they differ, REJECT IMMEDIATELY!
  const codeA = extractDesignCode(a);
  const codeB = extractDesignCode(b);
  if (codeA && codeB && codeA !== codeB) {
    return false;
  }

  // Stage 2: DB Prefix Match (DB SKU ends with Label SKU)
  // e.g. DB "Button-Pant-2055-Cream-34" ends with "-2055-cream-34"
  if (a.endsWith(`-${b}`) || a.endsWith(b)) return true;

  // Stage 3: Label Prefix Match (Label SKU ends with DB SKU)
  // e.g. Label "S-Shorts-2027-Dark Grey-M" ends with "-shorts-2027-dark grey-m"
  if (b.endsWith(`-${a}`) || b.endsWith(a)) return true;

  // Stage 4: Middle Type Match (Core Invariant Tail)
  // e.g. Label "S-Shorts-2027-Dark Grey-M" matches DB "Shorts-Waffle-2027-Dark Grey-M"
  const tailA = extractCoreTail(a);
  const tailB = extractCoreTail(b);
  if (tailA && tailB && tailA === tailB) return true;

  return false;
};

/**
 * Fast resolution of batch SKUs across AsinImports (or FlipkartImports), Products, and ProductVariants
 * Follows strict 4-stage order:
 * Stage 1: Exact Match (Stop if all found)
 * Stage 2: DB Prefix Match (Stop if all found)
 * Stage 3: Label Prefix Match (Stop if all found)
 * Stage 4: Core Invariant Tail Match (strictly DesignCode - Color - Size)
 *
 * CRITICAL RULE: NEVER overwrite an already matched ASIN/Rack!
 */
export const resolveSkusAcrossTables = async (userIds, skus = []) => {
  if (!Array.isArray(skus) || skus.length === 0) return [];
  // await ensureFlipkartImportTable(); // Uncomment when restoring FlipkartImport logic

  const cleanSkus = Array.from(
    new Set(
      skus
        .map((s) => String(s || "").trim())
        .filter((s) => s && s !== "N/A" && s !== "-")
    )
  );
  if (cleanSkus.length === 0) return [];

  // Master map of resolved label SKUs: lowerLabelSku -> { sku, asin, fsn, rackAddress }
  const resolvedMap = new Map();

  const markResolved = (labelSku, dbItem) => {
    if (!labelSku || !dbItem) return;
    const lower = labelSku.trim().toLowerCase();
    // CRITICAL: NEVER OVERWRITE an already matched label SKU!
    if (resolvedMap.has(lower)) return;

    const asin = dbItem.asin || dbItem.fsnCode || dbItem.fsn || dbItem.product?.asin || dbItem.product?.fsn || "";
    const fsn = dbItem.fsn || dbItem.asin || dbItem.fsnCode || dbItem.product?.fsn || dbItem.product?.asin || "";
    const rackAddress = dbItem.rackAddress || dbItem.product?.rackAddress || "";
    const generateBarcode = dbItem.generateBarcode || dbItem.product?.generateBarcode || "";

    resolvedMap.set(lower, {
      sku: labelSku, // Keep original shipping label SKU casing
      asin,
      fsn,
      rackAddress,
      generateBarcode,
    });
  };

  const getUnresolved = () => cleanSkus.filter((s) => !resolvedMap.has(s.toLowerCase()));

  // =========================================================================
  // STAGE 1: EXACT MATCH (sku == labelSku or asin/fsn == labelSku)
  // Check AsinImport -> Product -> ProductVariant
  // (FlipkartImport is commented out: fetching from AsinImport only)
  // If ALL skus are resolved, stop immediately and return!
  // =========================================================================
  /*
  // 1.0 FlipkartImport exact (FSN / SKU) - Commented out for now
  let unresolved = getUnresolved();
  if (unresolved.length > 0) {
    try {
      const exactFk = await prisma.flipkartImport.findMany({
        where: {
          userId: { in: userIds },
          OR: [
            { sku: { in: unresolved, mode: "insensitive" } },
            { fsn: { in: unresolved, mode: "insensitive" } },
          ],
        },
        select: { fsn: true, sku: true, rackAddress: true },
      });
      exactFk.forEach((item) => {
        const itemSkuLower = (item.sku || "").trim().toLowerCase();
        const itemFsnLower = (item.fsn || "").trim().toLowerCase();
        const matched = unresolved.find(
          (u) => u.toLowerCase() === itemSkuLower || u.toLowerCase() === itemFsnLower
        );
        if (matched) markResolved(matched, { asin: item.fsn, fsn: item.fsn, sku: item.sku, rackAddress: item.rackAddress });
      });
    } catch (e) {
      console.warn("Notice: Stage 1 FlipkartImport exact error:", e?.message);
    }
  }
  */

  let unresolved = getUnresolved();
  if (unresolved.length > 0) {
    try {
      // 1.1 AsinImport exact
      const exactAsin = await prisma.asinImport.findMany({
        where: {
          userId: { in: userIds },
          OR: [
            { sku: { in: unresolved, mode: "insensitive" } },
            { asin: { in: unresolved, mode: "insensitive" } },
          ],
        },
        select: { asin: true, sku: true, rackAddress: true, generateBarcode: true },
      });
      exactAsin.forEach((item) => {
        const itemSkuLower = (item.sku || "").trim().toLowerCase();
        const itemAsinLower = (item.asin || "").trim().toLowerCase();
        const matched = unresolved.find(
          (u) => u.toLowerCase() === itemSkuLower || u.toLowerCase() === itemAsinLower
        );
        if (matched) markResolved(matched, item);
      });
    } catch (e) {
      console.warn("Notice: Stage 1 AsinImport exact error:", e?.message);
    }
  }

  unresolved = getUnresolved();
  if (unresolved.length > 0) {
    try {
      // 1.2 Product exact
      const exactProduct = await prisma.product.findMany({
        where: {
          userId: { in: userIds },
          OR: [
            { sku: { in: unresolved, mode: "insensitive" } },
            { masterSku: { in: unresolved, mode: "insensitive" } },
            { asin: { in: unresolved, mode: "insensitive" } },
          ],
        },
        select: { sku: true, masterSku: true, asin: true, fsn: true, rackAddress: true, generateBarcode: true },
      });
      exactProduct.forEach((item) => {
        const pSkuLower = (item.sku || "").trim().toLowerCase();
        const pMasterLower = (item.masterSku || "").trim().toLowerCase();
        const pAsinLower = (item.asin || "").trim().toLowerCase();
        const matched = unresolved.find(
          (u) =>
            u.toLowerCase() === pSkuLower ||
            u.toLowerCase() === pMasterLower ||
            u.toLowerCase() === pAsinLower
        );
        if (matched) markResolved(matched, item);
      });
    } catch (e) {
      console.warn("Notice: Stage 1 Product exact error:", e?.message);
    }
  }

  unresolved = getUnresolved();
  if (unresolved.length > 0) {
    try {
      // 1.3 ProductVariant exact
      const exactVariant = await prisma.productVariant.findMany({
        where: {
          product: { userId: { in: userIds } },
          OR: [
            { sku: { in: unresolved, mode: "insensitive" } },
            { variantSku: { in: unresolved, mode: "insensitive" } },
            { asin: { in: unresolved, mode: "insensitive" } },
          ],
        },
        select: {
          sku: true,
          variantSku: true,
          asin: true,
          fsnCode: true,
          rackAddress: true,
          generateBarcode: true,
          product: { select: { asin: true, fsn: true, rackAddress: true, generateBarcode: true } },
        },
      });
      exactVariant.forEach((item) => {
        const vSkuLower = (item.sku || "").trim().toLowerCase();
        const vVarLower = (item.variantSku || "").trim().toLowerCase();
        const vAsinLower = (item.asin || "").trim().toLowerCase();
        const matched = unresolved.find(
          (u) =>
            u.toLowerCase() === vSkuLower ||
            u.toLowerCase() === vVarLower ||
            u.toLowerCase() === vAsinLower
        );
        if (matched) markResolved(matched, item);
      });
    } catch (e) {
      console.warn("Notice: Stage 1 ProductVariant exact error:", e?.message);
    }
  }

  // IF ALL FOUND IN STAGE 1, STOP AND RETURN!
  if (getUnresolved().length === 0) {
    return Array.from(resolvedMap.values());
  }

  // =========================================================================
  // STAGE 2: DB PREFIX MATCH (DB SKU has prefix: DB SKU ends with -<labelSku>)
  // e.g. DB "Army-Pant-2045-Mahendi-30" ends with "-2045-Mahendi-30"
  // e.g. DB "Button-Pant-2055-Cream-34" ends with "-2055-Cream-34"
  // e.g. DB "Formal-Pant-5207-Dark Grey-34" ends with "-Pant-5207-Dark Grey-34"
  // If ALL skus are resolved, stop immediately and return!
  // =========================================================================
  unresolved = getUnresolved();
  if (unresolved.length > 0) {
    const dbPrefixConditions = unresolved.flatMap((u) => [
      { sku: { endsWith: `-${u}`, mode: "insensitive" } },
      { sku: { endsWith: u, mode: "insensitive" } },
    ]);
    const dbPrefixVarConditions = unresolved.flatMap((u) => [
      { variantSku: { endsWith: `-${u}`, mode: "insensitive" } },
      { variantSku: { endsWith: u, mode: "insensitive" } },
      { sku: { endsWith: `-${u}`, mode: "insensitive" } },
      { sku: { endsWith: u, mode: "insensitive" } },
    ]);
    const dbPrefixProdConditions = unresolved.flatMap((u) => [
      { sku: { endsWith: `-${u}`, mode: "insensitive" } },
      { sku: { endsWith: u, mode: "insensitive" } },
      { masterSku: { endsWith: `-${u}`, mode: "insensitive" } },
      { masterSku: { endsWith: u, mode: "insensitive" } },
    ]);

    // 2.1 Check AsinImport
    try {
      const dbPrefixAsin = await prisma.asinImport.findMany({
        where: { userId: { in: userIds }, OR: dbPrefixConditions },
        select: { asin: true, sku: true, rackAddress: true, generateBarcode: true },
      });
      dbPrefixAsin.forEach((item) => {
        const dbLower = (item.sku || "").trim().toLowerCase();
        const codeDB = extractDesignCode(dbLower);
        const matched = getUnresolved().find((u) => {
          const uLower = u.toLowerCase();
          const codeU = extractDesignCode(uLower);
          if (codeDB && codeU && codeDB !== codeU) return false;
          return dbLower.endsWith(`-${uLower}`) || dbLower.endsWith(uLower);
        });
        if (matched) markResolved(matched, item);
      });
    } catch (e) {
      console.warn("Notice: Stage 2 AsinImport error:", e?.message);
    }

    // 2.2 Check Product if still unresolved
    if (getUnresolved().length > 0) {
      try {
        const dbPrefixProd = await prisma.product.findMany({
          where: { userId: { in: userIds }, OR: dbPrefixProdConditions },
          select: { sku: true, masterSku: true, asin: true, fsn: true, rackAddress: true, generateBarcode: true },
        });
        dbPrefixProd.forEach((item) => {
          const pSkuLower = (item.sku || "").trim().toLowerCase();
          const pMasterLower = (item.masterSku || "").trim().toLowerCase();
          const codeDB = extractDesignCode(pSkuLower) || extractDesignCode(pMasterLower);
          const matched = getUnresolved().find((u) => {
            const uLower = u.toLowerCase();
            const codeU = extractDesignCode(uLower);
            if (codeDB && codeU && codeDB !== codeU) return false;
            return (
              pSkuLower.endsWith(`-${uLower}`) ||
              pSkuLower.endsWith(uLower) ||
              pMasterLower.endsWith(`-${uLower}`) ||
              pMasterLower.endsWith(uLower)
            );
          });
          if (matched) markResolved(matched, item);
        });
      } catch (e) {
        console.warn("Notice: Stage 2 Product error:", e?.message);
      }
    }

    // 2.3 Check ProductVariant if still unresolved
    if (getUnresolved().length > 0) {
      try {
        const dbPrefixVar = await prisma.productVariant.findMany({
          where: { product: { userId: { in: userIds } }, OR: dbPrefixVarConditions },
          select: {
            sku: true,
            variantSku: true,
            asin: true,
            fsnCode: true,
            rackAddress: true,
            generateBarcode: true,
            product: { select: { asin: true, fsn: true, rackAddress: true, generateBarcode: true } },
          },
        });
        dbPrefixVar.forEach((item) => {
          const vSkuLower = (item.variantSku || item.sku || "").trim().toLowerCase();
          const codeDB = extractDesignCode(vSkuLower);
          const matched = getUnresolved().find((u) => {
            const uLower = u.toLowerCase();
            const codeU = extractDesignCode(uLower);
            if (codeDB && codeU && codeDB !== codeU) return false;
            return vSkuLower.endsWith(`-${uLower}`) || vSkuLower.endsWith(uLower);
          });
          if (matched) markResolved(matched, item);
        });
      } catch (e) {
        console.warn("Notice: Stage 2 ProductVariant error:", e?.message);
      }
    }
  }

  // IF ALL FOUND IN STAGE 2, STOP AND RETURN!
  if (getUnresolved().length === 0) {
    return Array.from(resolvedMap.values());
  }

  // =========================================================================
  // STAGE 3: LABEL PREFIX MATCH (Label SKU has prefix stripped BEFORE design code)
  // e.g. Label "S-Shorts-2027-Dark Grey-M" -> stripped: "Shorts-2027-Dark Grey-M"
  // Matches DB "Shorts-2027-Dark Grey-M"
  // If ALL skus are resolved, stop immediately and return!
  // =========================================================================
  unresolved = getUnresolved();
  if (unresolved.length > 0) {
    const labelCandidatesMap = new Map(); // candidateLower -> originalLabelSku
    unresolved.forEach((u) => {
      const candidates = getSafeSearchCandidates(u);
      candidates.forEach((c) => {
        if (c.toLowerCase() !== u.toLowerCase()) {
          labelCandidatesMap.set(c.toLowerCase(), u);
        }
      });
    });

    const searchCandidates = Array.from(labelCandidatesMap.keys());
    if (searchCandidates.length > 0) {
      // 3.1 AsinImport
      try {
        const labelPrefixAsin = await prisma.asinImport.findMany({
          where: {
            userId: { in: userIds },
            OR: [
              { sku: { in: searchCandidates, mode: "insensitive" } },
              { asin: { in: searchCandidates, mode: "insensitive" } },
            ],
          },
          select: { asin: true, sku: true, rackAddress: true, generateBarcode: true },
        });
        labelPrefixAsin.forEach((item) => {
          const dbLower = (item.sku || "").trim().toLowerCase();
          const matched = labelCandidatesMap.get(dbLower);
          if (matched && !resolvedMap.has(matched.toLowerCase())) {
            markResolved(matched, item);
          }
        });
      } catch (e) {
        console.warn("Notice: Stage 3 AsinImport error:", e?.message);
      }

      // 3.2 Product if still unresolved
      if (getUnresolved().length > 0) {
        try {
          const labelPrefixProd = await prisma.product.findMany({
            where: {
              userId: { in: userIds },
              OR: [
                { sku: { in: searchCandidates, mode: "insensitive" } },
                { masterSku: { in: searchCandidates, mode: "insensitive" } },
              ],
            },
            select: { sku: true, masterSku: true, asin: true, fsn: true, rackAddress: true, generateBarcode: true },
          });
          labelPrefixProd.forEach((item) => {
            const pLower = (item.sku || item.masterSku || "").trim().toLowerCase();
            const matched = labelCandidatesMap.get(pLower);
            if (matched && !resolvedMap.has(matched.toLowerCase())) {
              markResolved(matched, item);
            }
          });
        } catch (e) {
          console.warn("Notice: Stage 3 Product error:", e?.message);
        }
      }

      // 3.3 ProductVariant if still unresolved
      if (getUnresolved().length > 0) {
        try {
          const labelPrefixVar = await prisma.productVariant.findMany({
            where: {
              product: { userId: { in: userIds } },
              OR: [
                { variantSku: { in: searchCandidates, mode: "insensitive" } },
                { sku: { in: searchCandidates, mode: "insensitive" } },
              ],
            },
            select: {
              sku: true,
              variantSku: true,
              asin: true,
              fsnCode: true,
              rackAddress: true,
              generateBarcode: true,
              product: { select: { asin: true, fsn: true, rackAddress: true, generateBarcode: true } },
            },
          });
          labelPrefixVar.forEach((item) => {
            const vLower = (item.variantSku || item.sku || "").trim().toLowerCase();
            const matched = labelCandidatesMap.get(vLower);
            if (matched && !resolvedMap.has(matched.toLowerCase())) {
              markResolved(matched, item);
            }
          });
        } catch (e) {
          console.warn("Notice: Stage 3 ProductVariant error:", e?.message);
        }
      }
    }
  }

  // IF ALL FOUND IN STAGE 3, STOP AND RETURN!
  if (getUnresolved().length === 0) {
    return Array.from(resolvedMap.values());
  }

  // =========================================================================
  // STAGE 4: CORE INVARIANT TAIL MATCH (DesignCode - Color - Size)
  // Strictly checks for the 3 invariant tokens: <DesignCode>-<Color>-<Size>
  // e.g. "2045-Mahendi-30", "2055-Cream-34", "2027-Dark Grey-M"
  // Both SKUs must share the exact same 3 invariant components!
  // =========================================================================
  unresolved = getUnresolved();
  if (unresolved.length > 0) {
    const tailMap = new Map(); // normalizedCoreTail -> originalLabelSku
    const searchTokens = new Set();

    unresolved.forEach((u) => {
      const tail = extractCoreTail(u);
      if (tail) {
        tailMap.set(tail, u);
        searchTokens.add(tail);
      }
      // Also extract raw 3 tokens with original spaces (e.g. "2027-Dark Grey-M") for SQL matching
      const matchRaw = u.match(/(?:^|-)([a-z0-9]*\d+[a-z0-9]*-[^-]+-[^-]+)$/i);
      if (matchRaw && matchRaw[1]) {
        searchTokens.add(matchRaw[1].trim());
      }
      // Also add the design code itself (e.g. "2027") so SQL retrieves candidates
      const code = extractDesignCode(u);
      if (code && code.length >= 3) {
        searchTokens.add(code);
      }
    });

    const tokensList = Array.from(searchTokens);
    if (tokensList.length > 0) {
      const tailConditions = tokensList.flatMap((t) => [
        { sku: { endsWith: `-${t}`, mode: "insensitive" } },
        { sku: { endsWith: t, mode: "insensitive" } },
        { sku: { contains: t, mode: "insensitive" } },
      ]);
      const tailVarConditions = tokensList.flatMap((t) => [
        { variantSku: { endsWith: `-${t}`, mode: "insensitive" } },
        { variantSku: { endsWith: t, mode: "insensitive" } },
        { variantSku: { contains: t, mode: "insensitive" } },
        { sku: { endsWith: `-${t}`, mode: "insensitive" } },
        { sku: { endsWith: t, mode: "insensitive" } },
        { sku: { contains: t, mode: "insensitive" } },
      ]);
      const tailProdConditions = tokensList.flatMap((t) => [
        { sku: { endsWith: `-${t}`, mode: "insensitive" } },
        { sku: { endsWith: t, mode: "insensitive" } },
        { sku: { contains: t, mode: "insensitive" } },
        { masterSku: { endsWith: `-${t}`, mode: "insensitive" } },
        { masterSku: { endsWith: t, mode: "insensitive" } },
        { masterSku: { contains: t, mode: "insensitive" } },
      ]);

      // 4.1 AsinImport by Core Tail
      try {
        const tailAsin = await prisma.asinImport.findMany({
          where: { userId: { in: userIds }, OR: tailConditions },
          select: { asin: true, sku: true, rackAddress: true, generateBarcode: true },
        });
        tailAsin.forEach((item) => {
          const dbTail = extractCoreTail(item.sku);
          const matched = tailMap.get(dbTail);
          if (matched && !resolvedMap.has(matched.toLowerCase())) {
            markResolved(matched, item);
          }
        });
      } catch (e) {
        console.warn("Notice: Stage 4 AsinImport error:", e?.message);
      }

      // 4.2 Product by Core Tail if still unresolved
      if (getUnresolved().length > 0) {
        try {
          const tailProd = await prisma.product.findMany({
            where: { userId: { in: userIds }, OR: tailProdConditions },
            select: { sku: true, masterSku: true, asin: true, fsn: true, rackAddress: true, generateBarcode: true },
          });
          tailProd.forEach((item) => {
            const dbTail = extractCoreTail(item.sku) || extractCoreTail(item.masterSku);
            const matched = tailMap.get(dbTail);
            if (matched && !resolvedMap.has(matched.toLowerCase())) {
              markResolved(matched, item);
            }
          });
        } catch (e) {
          console.warn("Notice: Stage 4 Product error:", e?.message);
        }
      }

      // 4.3 ProductVariant by Core Tail if still unresolved
      if (getUnresolved().length > 0) {
        try {
          const tailVar = await prisma.productVariant.findMany({
            where: { product: { userId: { in: userIds } }, OR: tailVarConditions },
            select: {
              sku: true,
              variantSku: true,
              asin: true,
              fsnCode: true,
              rackAddress: true,
              generateBarcode: true,
              product: { select: { asin: true, fsn: true, rackAddress: true, generateBarcode: true } },
            },
          });
          tailVar.forEach((item) => {
            const dbTail = extractCoreTail(item.variantSku) || extractCoreTail(item.sku);
            const matched = tailMap.get(dbTail);
            if (matched && !resolvedMap.has(matched.toLowerCase())) {
              markResolved(matched, item);
            }
          });
        } catch (e) {
          console.warn("Notice: Stage 4 ProductVariant error:", e?.message);
        }
      }
    }
  }

  return Array.from(resolvedMap.values());
};
