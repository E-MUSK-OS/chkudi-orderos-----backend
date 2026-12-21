import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import {
  createInventory,
  getInventoryById,
  getInventoryByVariantId,
  getInventories,
  updateInventory,
  adjustInventory,
  deleteInventory,
} from "../repositories/inventory.repository.js";
import { AppError } from "../utils/AppError.js";
import prisma from "../config/prisma.js";
import { checkInventoryNotifications } from "./inventoryNotification.service.js";

export const syncProductInventoryService = async (
  productId,
  userId,
  tx = prisma,
  warehouseStocks = null
) => {
  if (!productId || !userId) return;

  try {
    let warehouses = await tx.warehouse.findMany({
      where: { userId },
    });

    if (warehouses.length === 0) {
      const defaultWh = await tx.warehouse.create({
        data: {
          userId,
          warehouseName: "Main Warehouse",
          warehouseCode: "WH-MAIN",
          isDefault: true,
          isActive: true,
        },
      });
      warehouses = [defaultWh];
    }

    const product = await tx.product.findFirst({
      where: { id: productId, userId },
      include: {
        variants: {
          include: {
            inventories: true,
          },
        },
      },
    });

    if (!product) return;

    let variants = product.variants;
    if (!variants || variants.length === 0) {
      const baseVariant = await tx.productVariant.create({
        data: {
          productId: product.id,
          variantSku: product.masterSku,
          asin: product.asin,
          rackAddress: product.rackAddress,
          isActive: product.isActive,
        },
        include: {
          inventories: true,
        },
      });
      variants = [baseVariant];
    }

    const hasCustomAllocations =
      Array.isArray(warehouseStocks) && warehouseStocks.length > 0;
    const allocationMap = new Map();
    if (hasCustomAllocations) {
      for (const entry of warehouseStocks) {
        if (entry?.warehouseId) {
          allocationMap.set(entry.warehouseId, {
            openingStock: Math.max(0, Number(entry.openingStock) || 0),
            reorderLevel: Math.max(0, Number(entry.reorderLevelStock ?? entry.reorderLevel) || 0),
          });
        }
      }
    }

    const openingStock = Number(product.openingStock) || 0;
    const reorderLevel = Number(product.reorderLevelStock) || 10;

    const targetWarehouses = hasCustomAllocations
      ? warehouses.filter((w) => allocationMap.has(w.id))
      : warehouses;

    for (const variant of variants) {
      for (const warehouse of targetWarehouses) {
        const customAlloc = allocationMap.get(warehouse.id);
        const targetStock = customAlloc ? customAlloc.openingStock : openingStock;
        const targetReorder = customAlloc ? customAlloc.reorderLevel : reorderLevel;

        const existing =
          (variant.inventories || []).find((inv) => inv.warehouseId === warehouse.id) ||
          (await tx.productInventory.findUnique({
            where: {
              productVariantId_warehouseId: {
                productVariantId: variant.id,
                warehouseId: warehouse.id,
              },
            },
          }));

        if (!existing) {
          const created = await tx.productInventory.create({
            data: {
              productVariantId: variant.id,
              warehouseId: warehouse.id,
              userId,
              availableStock: targetStock,
              reservedStock: 0,
              incomingStock: 0,
              damagedStock: 0,
              reorderLevel: targetReorder,
            },
          });
          await tx.$executeRawUnsafe(
            `UPDATE "ProductInventory" SET "totalStock" = $1 WHERE "id" = $2`,
            targetStock,
            created.id,
          );
        } else if (customAlloc) {
          await tx.productInventory.update({
            where: { id: existing.id },
            data: {
              reorderLevel: customAlloc.reorderLevel,
              availableStock: customAlloc.openingStock,
            },
          });
          await tx.$executeRawUnsafe(
            `UPDATE "ProductInventory" SET "totalStock" = $1 WHERE "id" = $2`,
            customAlloc.openingStock,
            existing.id,
          );
        }
      }
    }
  } catch (err) {
    console.error(`syncProductInventoryService error for product ${productId}:`, err);
  }
};

export const syncManyProductsInventoryService = async (productIds, userId) => {
  if (!userId || !Array.isArray(productIds) || productIds.length === 0) return;

  try {
    let [warehouses, variants] = await Promise.all([
      prisma.warehouse.findMany({ where: { userId } }),
      prisma.productVariant.findMany({
        where: { productId: { in: productIds } },
        select: {
          id: true,
          productId: true,
          product: { select: { openingStock: true, reorderLevelStock: true } },
          inventories: { select: { warehouseId: true } },
        },
      }),
    ]);

    if (warehouses.length === 0) {
      const defaultWh = await prisma.warehouse.create({
        data: {
          userId,
          warehouseName: "Main Warehouse",
          warehouseCode: "WH-MAIN",
          isDefault: true,
          isActive: true,
        },
      });
      warehouses = [defaultWh];
    }

    if (variants.length === 0) return;

    const toCreate = [];
    const createdVariantIds = new Set();

    for (const v of variants) {
      const existingWhIds = new Set((v.inventories || []).map((inv) => inv.warehouseId));
      const openingStock = Number(v.product?.openingStock) || 0;
      const reorderLevel = Number(v.product?.reorderLevelStock) || 10;

      for (const w of warehouses) {
        if (!existingWhIds.has(w.id)) {
          toCreate.push({
            productVariantId: v.id,
            warehouseId: w.id,
            userId,
            availableStock: openingStock,
            reservedStock: 0,
            incomingStock: 0,
            damagedStock: 0,
            reorderLevel,
          });
          createdVariantIds.add(v.id);
        }
      }
    }

    if (toCreate.length > 0) {
      await prisma.productInventory.createMany({
        data: toCreate,
        skipDuplicates: true,
      });

      const vIds = Array.from(createdVariantIds);
      await prisma.$executeRaw`
        UPDATE "ProductInventory"
        SET "totalStock" = "availableStock"
        WHERE "userId" = ${userId}
          AND "productVariantId" = ANY(${vIds}::text[])
          AND "totalStock" = 0
          AND "availableStock" > 0
      `;
    }
  } catch (err) {
    console.error("syncManyProductsInventoryService error:", err);
  }
};

export const ensureAllUserProductsInventoryService = async (userId) => {
  if (!userId) return;

  try {
    let warehouses = await prisma.warehouse.findMany({
      where: { userId },
    });

    if (warehouses.length === 0) {
      const defaultWh = await prisma.warehouse.create({
        data: {
          userId,
          warehouseName: "Main Warehouse",
          warehouseCode: "WH-MAIN",
          isDefault: true,
          isActive: true,
        },
      });
      warehouses = [defaultWh];
    }

    const products = await prisma.product.findMany({
      where: { userId },
      include: {
        variants: {
          include: {
            inventories: true,
          },
        },
      },
    });

    for (const product of products) {
      let variants = product.variants;
      if (!variants || variants.length === 0) {
        const baseVariant = await prisma.productVariant.create({
          data: {
            productId: product.id,
            variantSku: product.masterSku,
            asin: product.asin,
            rackAddress: product.rackAddress,
            isActive: product.isActive,
          },
          include: {
            inventories: true,
          },
        });
        variants = [baseVariant];
      }

      const openingStock = Number(product.openingStock) || 0;
      const reorderLevel = Number(product.reorderLevelStock) || 10;

      for (const variant of variants) {
        for (const warehouse of warehouses) {
          const hasInv = (variant.inventories || []).some(
            (inv) => inv.warehouseId === warehouse.id
          );
          if (!hasInv) {
            await prisma.productInventory.create({
              data: {
                productVariantId: variant.id,
                warehouseId: warehouse.id,
                userId,
                availableStock: openingStock,
                reservedStock: 0,
                incomingStock: 0,
                damagedStock: 0,
                reorderLevel: reorderLevel,
              },
            }).then((created) =>
              prisma.$executeRawUnsafe(
                `UPDATE "ProductInventory" SET "totalStock" = $1 WHERE "id" = $2`,
                openingStock,
                created.id,
              )
            ).catch((err) => console.warn("Auto-create inventory warning:", err));
          }
        }
      }
    }
  } catch (err) {
    console.error(`ensureAllUserProductsInventoryService error for user ${userId}:`, err);
  }
};

export const getInventoriesService = async ({
  userId,
  warehouseId,
  page,
  limit,
  search,
  productId,
  variantStatus,
  sortBy,
  sortOrder,
}) => {
  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  try {
    await ensureAllUserProductsInventoryService(userId);
  } catch (syncErr) {
    console.error("Failed to auto-sync user products to inventory:", syncErr);
  }

  const result = await getInventories({
    userId,
    warehouseId,
    page,
    limit,
    search,
    productId,
    variantStatus,
    sortBy,
    sortOrder,
  });

  return result;
};

export const getInventoryByIdService = async (id, userId) => {
  if (!id) {
    throw new AppError("Inventory id is required.", 400);
  }

  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  const inventory = await getInventoryById(id);

  if (!inventory) {
    throw new AppError("Inventory not found.", 404);
  }

  if (inventory.userId !== userId) {
    throw new AppError("You are not authorized to access this inventory.", 403);
  }

  return inventory;
};

export const updateInventoryService = async (id, userId, data) => {
  if (!id) {
    throw new AppError("Inventory id is required.", 400);
  }

  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  const inventory = await getInventoryById(id);

  if (!inventory) {
    throw new AppError("Inventory not found.", 404);
  }

  if (inventory.userId !== userId) {
    throw new AppError("You are not authorized to update this inventory.", 403);
  }

  if (data.reorderLevel !== undefined && data.reorderLevel < 0) {
    throw new AppError("Reorder level cannot be less than 0.", 400);
  }

  const updatedInventory = await updateInventory(id, data);

  return updatedInventory;
};

export const adjustInventoryService = async (id, userId, data) => {
  const { quantity, adjustmentType, reason } = data;

  // ======================================================
  // Validate Input
  // ======================================================

  if (!id) {
    throw new AppError("Inventory id is required.", 400);
  }

  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  if (!quantity || quantity <= 0) {
    throw new AppError("Quantity must be greater than 0.", 400);
  }

  if (!["IN", "OUT"].includes(adjustmentType)) {
    throw new AppError("Invalid adjustment type.", 400);
  }

  if (!reason?.trim()) {
    throw new AppError("Reason is required.", 400);
  }

  // ======================================================
  // Transaction
  // ======================================================

  return await prisma.$transaction(async (tx) => {
    // ======================================================
    // Get Inventory
    // ======================================================

    const inventory = await getInventoryById(id, tx);

    if (!inventory) {
      throw new AppError("Inventory not found.", 404);
    }

    // ======================================================
    // Ownership Check
    // ======================================================

    if (inventory.userId !== userId) {
      throw new AppError(
        "You are not authorized to update this inventory.",
        403,
      );
    }

    // ======================================================
    // Calculate Available Stock
    // ======================================================

    let availableStock = inventory.availableStock;
    let totalStock = inventory.totalStock;
    if (typeof totalStock !== "number") {
      const totalRows = await tx.$queryRawUnsafe(
        `SELECT "totalStock" FROM "ProductInventory" WHERE "id" = $1`,
        id,
      );
      totalStock = Number(totalRows?.[0]?.totalStock ?? availableStock ?? 0);
    }

    if (adjustmentType === "IN") {
      availableStock += quantity;
      if (availableStock > totalStock) {
        throw new AppError(
          `Stock (${availableStock}) cannot exceed Current Stock (${totalStock}).`,
          400,
        );
      }
    }

    if (adjustmentType === "OUT") {
      if (availableStock < quantity) {
        throw new AppError("Insufficient stock available.", 400);
      }

      availableStock -= quantity;
    }

    // ======================================================
    // Update Inventory
    // ======================================================

    const updatedInventory = await adjustInventory(
      id,
      {
        availableStock,
      },
      tx,
    );

    const inventoryWithRelations = await tx.productInventory.findUnique({
      where: {
        id: updatedInventory.id,
      },
      include: {
        productVariant: {
          include: {
            product: true,
          },
        },
      },
    });

    const notificationFlags = await checkInventoryNotifications(
      inventoryWithRelations,
    );

    if (notificationFlags) {
      await tx.productInventory.update({
        where: {
          id: updatedInventory.id,
        },
        data: notificationFlags,
      });
    }

    // ======================================================
    // Future Inventory History
    // ======================================================

    /*
    await createInventoryHistory(
      {
        inventoryId: inventory.id,
        productVariantId: inventory.productVariantId,
        userId,
        adjustmentType,
        quantity,
        previousStock: inventory.availableStock,
        currentStock: availableStock,
        reason,
      },
      tx
    );
    */

    return updatedInventory;
  });
};

export const createInventoryService = async (
  productVariantId,
  warehouseId,
  userId,
  tx,
) => {
  if (!productVariantId) {
    throw new AppError("Product variant id is required.", 400);
  }

  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  // const existingInventory = await getInventoryByVariantId(productVariantId);
  const existingInventory = await getInventoryByVariantId(
    productVariantId,
    warehouseId,
    tx,
  );

  if (existingInventory) {
    throw new AppError("Inventory already exists for this variant.", 409);
  }

  return await createInventory(
    {
      productVariantId,

      warehouseId,

      userId,

      availableStock: 0,

      reservedStock: 0,

      damagedStock: 0,

      incomingStock: 0,

      reorderLevel: 10,
    },
    tx,
  );
};

export const deleteInventoryService = async (id, userId) => {
  // ======================================================
  // Validate Input
  // ======================================================

  if (!id) {
    throw new AppError("Inventory id is required.", 400);
  }

  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  // ======================================================
  // Get Inventory
  // ======================================================

  const inventory = await getInventoryById(id);

  if (!inventory) {
    throw new AppError("Inventory not found.", 404);
  }

  // ======================================================
  // Ownership Check
  // ======================================================

  if (inventory.userId !== userId) {
    throw new AppError("You are not authorized to delete this inventory.", 403);
  }

  // ======================================================
  // Delete Inventory
  // ======================================================

  await deleteInventory(id);

  return {
    success: true,
    message: "Inventory deleted successfully.",
  };
};

export const exportInventoryService = async (userId, warehouseId) => {
  if (!userId) throw new AppError("User not found.", 401);

  const inventories = await prisma.productInventory.findMany({
    // where: { userId },
    where: {
      userId,

      ...(warehouseId && {
        warehouseId,
      }),
    },
    include: {
      warehouse: {
        select: {
          warehouseName: true,
          warehouseCode: true,
        },
      },

      productVariant: {
        include: {
          product: true,
          attributes: {
            include: {
              productAttribute: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!inventories.length) {
    throw new AppError("No inventory found to export.", 404);
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "OMS";
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet("Inventory");

  const attributeNames = [
    ...new Set(
      inventories.flatMap((inventory) =>
        inventory.productVariant.attributes.map(
          (attribute) => attribute.productAttribute.attributeName,
        ),
      ),
    ),
  ];

  const hasAsin = inventories.some(
    (inv) =>
      Boolean(inv.productVariant?.asin?.trim()) ||
      Boolean(inv.productVariant?.product?.asin?.trim()) ||
      (inv.productVariant?.product?.marketplace &&
        ["all", "amazon"].some((m) =>
          inv.productVariant.product.marketplace.toLowerCase().includes(m),
        )),
  );

  const hasMyntraSku = inventories.some(
    (inv) =>
      Boolean(inv.productVariant?.myntraSku?.trim()) ||
      Boolean(inv.productVariant?.product?.myntraSku?.trim()) ||
      (inv.productVariant?.product?.marketplace &&
        ["all", "myntra"].some((m) =>
          inv.productVariant.product.marketplace.toLowerCase().includes(m),
        )),
  );

  const hasFsnCode = inventories.some(
    (inv) =>
      Boolean(inv.productVariant?.fsnCode?.trim()) ||
      Boolean(inv.productVariant?.product?.fsnCode?.trim()) ||
      (inv.productVariant?.product?.marketplace &&
        ["all", "flipkart", "flipkart"].some((m) =>
          inv.productVariant.product.marketplace.toLowerCase().includes(m),
        )),
  );

  worksheet.columns = [
    { header: "Warehouse Name", key: "warehouseName", width: 28 },
    { header: "Warehouse Code", key: "warehouseCode", width: 22 },
    { header: "Product Name", key: "productName", width: 35 },
    { header: "Master SKU", key: "masterSku", width: 25 },
    { header: "Variant SKU", key: "variantSku", width: 30 },
    ...(hasAsin ? [{ header: "ASIN", key: "asin", width: 22 }] : []),
    ...(hasMyntraSku ? [{ header: "Myntra SKU", key: "myntraSku", width: 22 }] : []),
    ...(hasFsnCode ? [{ header: "FSN Code", key: "fsnCode", width: 22 }] : []),
    ...attributeNames.map((name) => ({
      header: name,
      key: name,
      width: 18,
    })),
    { header: "Available", key: "availableStock", width: 15 },
    { header: "Reserved", key: "reservedStock", width: 15 },
    { header: "Incoming", key: "incomingStock", width: 15 },
    { header: "Damaged", key: "damagedStock", width: 15 },
    { header: "Reorder", key: "reorderLevel", width: 15 },
  ];

  const headerRow = worksheet.getRow(1);
  headerRow.height = 25;
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.alignment = { vertical: "middle", horizontal: "center" };

  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: {
        argb: "FF0A0E1A",
      },
    };
    cell.border = {
      top: { style: "thin" },
      left: { style: "thin" },
      bottom: { style: "thin" },
      right: { style: "thin" },
    };
  });

  // inventories.forEach((inventory) => {
  //   const attributes = inventory.productVariant.attributes
  //     .map(
  //       (attribute) =>
  //         `${attribute.productAttribute.attributeName}: ${attribute.attributeValue}`,
  //     )
  //     .join(", ");

  //   worksheet.addRow({
  //     productName: inventory.productVariant.product.productName,
  //     masterSku: inventory.productVariant.product.masterSku,
  //     variantSku: inventory.productVariant.variantSku,
  //     attributes,
  //     availableStock: inventory.availableStock,
  //     reservedStock: inventory.reservedStock,
  //     incomingStock: inventory.incomingStock,
  //     damagedStock: inventory.damagedStock,
  //     reorderLevel: inventory.reorderLevel,
  //   });
  // });

  inventories.forEach((inventory) => {
    const row = {
      warehouseName: inventory.warehouse.warehouseName,

      warehouseCode: inventory.warehouse.warehouseCode,

      productName: inventory.productVariant.product.productName,

      masterSku: inventory.productVariant.product.masterSku,

      variantSku: inventory.productVariant.variantSku,
      ...(hasAsin
        ? {
          asin:
            inventory.productVariant?.asin ||
            inventory.productVariant?.product?.asin ||
            "",
        }
        : {}),
      ...(hasMyntraSku
        ? {
          myntraSku:
            inventory.productVariant?.myntraSku ||
            inventory.productVariant?.product?.myntraSku ||
            "",
        }
        : {}),
      ...(hasFsnCode
        ? {
          fsnCode:
            inventory.productVariant?.fsnCode ||
            inventory.productVariant?.product?.fsnCode ||
            "",
        }
        : {}),

      availableStock: inventory.availableStock,

      reservedStock: inventory.reservedStock,

      incomingStock: inventory.incomingStock,

      damagedStock: inventory.damagedStock,

      reorderLevel: inventory.reorderLevel,
    };

    inventory.productVariant.attributes.forEach((attribute) => {
      row[attribute.productAttribute.attributeName] = attribute.attributeValue;
    });

    worksheet.addRow(row);
  });

  worksheet.views = [{ state: "frozen", ySplit: 1 }];
  worksheet.autoFilter = { from: "A1", to: "I1" };

  return workbook;
};

export const importInventoryService = async (userId, file) => {
  if (!userId) {
    throw new AppError("User not found.", 401);
  }

  if (!file) {
    throw new AppError("Excel file is required.", 400);
  }

  // if (!warehouseId) {
  //   throw new AppError("Warehouse is required.", 400);
  // }

  const workbook = new ExcelJS.Workbook();

  await workbook.xlsx.load(file.buffer);

  const worksheet = workbook.getWorksheet(1);

  if (!worksheet) {
    throw new AppError("Worksheet not found.", 400);
  }

  // ======================================================
  // Header Mapping
  // ======================================================

  const headerRow = worksheet.getRow(1);

  const headerMap = {};

  headerRow.eachCell((cell, colNumber) => {
    headerMap[String(cell.value).trim()] = colNumber;
  });

  // ======================================================
  // Required Headers
  // ======================================================

  const requiredHeaders = [
    "Warehouse Code",
    "Variant SKU",
    "Available",
    "Reserved",
    "Incoming",
    "Damaged",
    "Reorder",
  ];

  for (const header of requiredHeaders) {
    if (!headerMap[header]) {
      throw new AppError(`Missing required column: ${header}`, 400);
    }
  }

  // ======================================================
  // Read Excel Rows
  // ======================================================

  const rows = [];

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    rows.push({
      rowNumber,

      warehouseCode: String(
        row.getCell(headerMap["Warehouse Code"]).value ?? "",
      ).trim(),

      variantSku: String(
        row.getCell(headerMap["Variant SKU"]).value ?? "",
      ).trim(),

      availableStock: Number(row.getCell(headerMap["Available"]).value ?? 0),

      reservedStock: Number(row.getCell(headerMap["Reserved"]).value ?? 0),

      incomingStock: Number(row.getCell(headerMap["Incoming"]).value ?? 0),

      damagedStock: Number(row.getCell(headerMap["Damaged"]).value ?? 0),

      reorderLevel: Number(row.getCell(headerMap["Reorder"]).value ?? 0),
    });
  });

  // ======================================================
  // Collect Variant SKU
  // ======================================================

  const variantSkus = rows.map((row) => row.variantSku).filter(Boolean);
  const warehouseCodes = rows.map((row) => row.warehouseCode).filter(Boolean);

  // ======================================================
  // Transaction
  // ======================================================

  return await prisma.$transaction(
    async (tx) => {
      // ======================================================
      // Fetch All Inventories (Single Query)
      // ======================================================

      // const inventories = await tx.productInventory.findMany({
      //   where: {
      //     userId,
      //     productVariant: {
      //       variantSku: {
      //         in: variantSkus,
      //       },
      //     },
      //   },
      const inventories = await tx.productInventory.findMany({
        where: {
          userId,

          warehouse: {
            userId,

            warehouseCode: {
              in: warehouseCodes,
            },
          },

          productVariant: {
            variantSku: {
              in: variantSkus,
            },
          },
        },
        include: {
          warehouse: {
            select: {
              id: true,
              warehouseCode: true,
            },
          },

          productVariant: {
            select: {
              id: true,
              variantSku: true,
            },
          },
        },
      });

      // ======================================================
      // Create Inventory Map
      // ======================================================

      const inventoryMap = new Map();

      for (const inventory of inventories) {
        const key = `${inventory.warehouse.warehouseCode}_${inventory.productVariant.variantSku}`;

        inventoryMap.set(key, inventory);
      }

      let updated = 0;

      let failed = 0;

      const errors = [];

      // ======================================================
      // Update Rows
      // ======================================================

      for (const row of rows) {
        // Variant SKU Validation
        if (!row.warehouseCode) {
          failed++;

          errors.push({
            row: row.rowNumber,
            variantSku: row.variantSku,
            message: "Warehouse Code is required",
          });

          continue;
        }

        if (!row.variantSku) {
          failed++;

          errors.push({
            row: row.rowNumber,
            variantSku: "",
            message: "Variant SKU is required",
          });

          continue;
        }

        // Number Validation

        const stockFields = [
          "availableStock",
          "reservedStock",
          "incomingStock",
          "damagedStock",
          "reorderLevel",
        ];

        const hasInvalidNumber = stockFields.some((field) =>
          Number.isNaN(row[field]),
        );

        if (hasInvalidNumber) {
          failed++;

          errors.push({
            row: row.rowNumber,
            variantSku: row.variantSku,
            message: "Invalid stock value",
          });

          continue;
        }

        // Get Inventory From Map

        const key = `${row.warehouseCode}_${row.variantSku}`;

        const inventory = inventoryMap.get(key);

        if (!inventory) {
          failed++;

          errors.push({
            row: row.rowNumber,
            variantSku: row.variantSku,
            message: "Variant SKU not found",
          });

          continue;
        }

        // Update Inventory

        const updatedInventory = await tx.productInventory.update({
          where: {
            id: inventory.id,
          },
          data: {
            availableStock: row.availableStock,
            reservedStock: row.reservedStock,
            incomingStock: row.incomingStock,
            damagedStock: row.damagedStock,
            reorderLevel: row.reorderLevel,
          },
        });

        // const inventoryWithRelations = await tx.productInventory.findUnique({
        //   where: {
        //     id: updatedInventory.id,
        //   },
        //   include: {
        //     productVariant: {
        //       include: {
        //         product: true,
        //       },
        //     },
        //   },
        // });

        // const notificationFlags = await checkInventoryNotifications(
        //   inventoryWithRelations,
        // );

        // if (notificationFlags) {
        //   await tx.productInventory.update({
        //     where: {
        //       id: updatedInventory.id,
        //     },
        //     data: notificationFlags,
        //   });
        // }

        updated++;
      }

      return {
        totalRows: rows.length,
        updated,
        failed,
        errors,
      };
    },
    {
      maxWait: 10000,
      timeout: 30000,
    },
  );
};

const REQUIRED_CURRENT_STOCK_COLUMNS = [
  "MarketplaceName",
  "GrandParentProductSKU",
  "ProductSKU",
  "MarketplaceASIN",
  "MarketplaceReservedCurrentStock",
  "BoxPOScanPendingUnits",
];

const REQUIRED_DOWNLOADED_STOCK_COLUMNS = [
  "Product Master SKU",
  "Variant SKU",
  "ASIN",
  "Current Stock",
  "Stock",
  "Warehouse Name",
];

/**
 * Parses an uploaded Excel (.xlsx/.xls) file, validates the required 6-column format,
 * matches MarketplaceASIN against user's variant asin / myntraSku / fsnCode,
 * and updates ProductInventory.totalStock with MarketplaceReservedCurrentStock.
 */
export const uploadCurrentStockFromExcelService = async (
  userId,
  warehouseId,
  file,
) => {
  if (!userId) {
    throw new AppError("User not found.", 401);
  }
  if (!file || !file.buffer) {
    throw new AppError("Excel file is required.", 400);
  }

  const allowedExts = [".xlsx", ".xls", ".csv", ".xlsm", ".xlsb", ".ods"];
  const lowerName = (file.originalname || "").toLowerCase();
  if (!allowedExts.some((ext) => lowerName.endsWith(ext))) {
    throw new AppError(
      "Only Excel (.xlsx, .xls, .xlsm, .xlsb, .ods) and CSV (.csv) files are allowed.",
      400,
    );
  }

  const workbook = XLSX.read(file.buffer, { type: "buffer" });
  const firstSheetName = workbook.SheetNames?.[0];
  if (!firstSheetName) {
    throw new AppError("Uploaded Excel file has no sheets.", 400);
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawMatrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
  if (!rawMatrix || rawMatrix.length === 0) {
    throw new AppError("Uploaded Excel file is empty.", 400);
  }

  const headerRow = (rawMatrix[0] || []).map((h) => String(h ?? "").trim());
  const missingMarketplaceCols = REQUIRED_CURRENT_STOCK_COLUMNS.filter(
    (col) => !headerRow.includes(col),
  );
  const missingDownloadedCols = REQUIRED_DOWNLOADED_STOCK_COLUMNS.filter(
    (col) => !headerRow.includes(col),
  );
  const isMarketplaceFormat = missingMarketplaceCols.length === 0;
  const isDownloadedFormat = missingDownloadedCols.length === 0;
  if (!isMarketplaceFormat && !isDownloadedFormat) {
    throw new AppError(
      `Invalid Excel format. Missing required column(s): ${missingDownloadedCols.join(", ")}`,
      400,
    );
  }

  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  if (!rows.length) {
    throw new AppError("Uploaded Excel file contains no data rows.", 400);
  }

  const products = await prisma.product.findMany({
    where: { userId },
    select: {
      id: true,
      asin: true,
      myntraSku: true,
      fsnCode: true,
      variants: {
        select: {
          id: true,
          variantSku: true,
          asin: true,
          myntraSku: true,
          fsnCode: true,
        },
      },
    },
  });

  const variantIdsByCode = new Map();
  const variantIdsBySku = new Map();
  const addToMap = (map, rawCode, variantIds) => {
    const code = String(rawCode ?? "").trim().toUpperCase();
    if (!code) return;
    const list = map.get(code) || [];
    for (const vId of variantIds) {
      if (!list.includes(vId)) list.push(vId);
    }
    map.set(code, list);
  };
  const addCode = (rawCode, variantIds) => addToMap(variantIdsByCode, rawCode, variantIds);

  for (const p of products) {
    const variants = p.variants || [];
    if (variants.length === 0) continue;

    const pVariantIds = variants.map((v) => v.id);
    addCode(p.asin, pVariantIds);
    addCode(p.myntraSku, pVariantIds);
    addCode(p.fsnCode, pVariantIds);

    for (const v of variants) {
      addCode(v.asin, [v.id]);
      addCode(v.myntraSku, [v.id]);
      addCode(v.fsnCode, [v.id]);
      addToMap(variantIdsBySku, v.variantSku, [v.id]);
    }
  }

  const updatesByVariantId = new Map();
  const unmatchedAsins = [];
  let skippedMultiAsinCount = 0;

  for (const row of rows) {
    const rawAsinCell = String(
      isMarketplaceFormat ? row.MarketplaceASIN ?? "" : row.ASIN ?? ""
    ).trim();
    const rawSkuCell = isDownloadedFormat ? String(row["Variant SKU"] ?? "").trim() : "";

    let matchedIds = null;
    if (rawAsinCell && rawAsinCell !== "--") {
      // Skip rows where MarketplaceASIN has more than one ASIN
      const asinTokens = rawAsinCell
        .split(/[,;|/\r\n\t\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      if (asinTokens.length !== 1) {
        skippedMultiAsinCount++;
        continue;
      }

      const code = asinTokens[0].toUpperCase();
      matchedIds = variantIdsByCode.get(code);
      if ((!matchedIds || matchedIds.length === 0) && isDownloadedFormat && rawSkuCell && rawSkuCell !== "--") {
        matchedIds = variantIdsBySku.get(rawSkuCell.toUpperCase());
      }
      if (!matchedIds || matchedIds.length === 0) {
        if (!unmatchedAsins.includes(code)) unmatchedAsins.push(code);
        continue;
      }
    } else if (isDownloadedFormat && rawSkuCell && rawSkuCell !== "--") {
      matchedIds = variantIdsBySku.get(rawSkuCell.toUpperCase());
      if (!matchedIds || matchedIds.length === 0) {
        if (!unmatchedAsins.includes(rawSkuCell.toUpperCase())) {
          unmatchedAsins.push(rawSkuCell.toUpperCase());
        }
        continue;
      }
    } else {
      continue;
    }

    const rawStock = isMarketplaceFormat
      ? row.MarketplaceReservedCurrentStock
      : row["Current Stock"] !== "" &&
          row["Current Stock"] !== undefined &&
          row["Current Stock"] !== null
        ? row["Current Stock"]
        : row.Stock;
    const parsedStock = Number(rawStock);
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      continue;
    }
    const targetTotalStock = Math.floor(parsedStock);

    for (const vId of matchedIds) {
      updatesByVariantId.set(vId, targetTotalStock);
    }
  }

  let updatedCount = 0;
  if (updatesByVariantId.size > 0) {
    const variantIds = [];
    const targetStocks = [];
    for (const [variantId, targetTotalStock] of updatesByVariantId.entries()) {
      variantIds.push(variantId);
      targetStocks.push(targetTotalStock);
    }

    if (warehouseId) {
      const count = await prisma.$executeRawUnsafe(
        `UPDATE "ProductInventory" AS pi
         SET "totalStock" = v.stock,
             "availableStock" = LEAST(pi."availableStock", v.stock),
             "updatedAt" = NOW()
         FROM unnest($1::text[], $2::int[]) AS v(variant_id, stock)
         WHERE pi."userId" = $3
           AND pi."productVariantId" = v.variant_id
           AND pi."warehouseId" = $4`,
        variantIds,
        targetStocks,
        userId,
        warehouseId,
      );
      updatedCount = Number(count || 0);
    } else {
      const count = await prisma.$executeRawUnsafe(
        `UPDATE "ProductInventory" AS pi
         SET "totalStock" = v.stock,
             "availableStock" = LEAST(pi."availableStock", v.stock),
             "updatedAt" = NOW()
         FROM unnest($1::text[], $2::int[]) AS v(variant_id, stock)
         WHERE pi."userId" = $3
           AND pi."productVariantId" = v.variant_id`,
        variantIds,
        targetStocks,
        userId,
      );
      updatedCount = Number(count || 0);
    }
  }

  return {
    totalRows: rows.length,
    matchedVariantsCount: updatesByVariantId.size,
    updatedCount,
    skippedMultiAsinCount,
    unmatchedAsins,
  };
};
