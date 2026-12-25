import prisma from "../config/prisma.js";

// ==================================================================================
// ============================== COMMON INCLUDE ====================================
// ==================================================================================

// const inventoryInclude = {
//   productVariant: {
//     include: {
//       product: true,
//       attributes: {
//         include: {
//           productAttribute: true,
//         },
//       },
//     },
//   },
// };

const inventoryInclude = {
  warehouse: {
    select: {
      id: true,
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
};

// ==================================================================================
// ============================== CREATE INVENTORY ==================================
// ==================================================================================

export const createInventory = async (data, tx = prisma) => {
  return tx.productInventory.create({
    data,
  });
};

// ==================================================================================
// ============================ GET INVENTORY BY ID =================================
// ==================================================================================

export const getInventoryById = async (id, tx = prisma) => {
  return tx.productInventory.findUnique({
    where: {
      id,
    },
    include: inventoryInclude,
  });
};

// ==================================================================================
// ======================= GET INVENTORY BY VARIANT ID ==============================
// ==================================================================================

// export const getInventoryByVariantId = async (
//   productVariantId,
//   tx = prisma,
// ) => {
//   return tx.productInventory.findUnique({
//     where: {
//       productVariantId,
//     },
//     include: inventoryInclude,
//   });
// };

export const getInventoryByVariantId = async (
  productVariantId,
  warehouseId,
  tx = prisma,
) => {
  return tx.productInventory.findUnique({
    where: {
      productVariantId_warehouseId: {
        productVariantId,
        warehouseId,
      },
    },
    include: inventoryInclude,
  });
};

// ==================================================================================
// ============================== UPDATE INVENTORY ==================================
// ==================================================================================

export const updateInventory = async (id, data, tx = prisma) => {
  return tx.productInventory.update({
    where: {
      id,
    },
    data,
  });
};

// ==================================================================================
// ============================== ADJUST INVENTORY ==================================
// ==================================================================================

export const adjustInventory = async (id, data, tx = prisma) => {
  return tx.productInventory.update({
    where: {
      id,
    },
    data,
  });
};

// ==================================================================================
// ============================== DELETE INVENTORY ==================================
// ==================================================================================

export const deleteInventory = async (id, tx = prisma) => {
  return tx.productInventory.delete({
    where: {
      id,
    },
  });
};

export const getInventories = async ({
  userId,
  counting = false,

  warehouseId,

  marketplace,

  page = 1,

  limit = 10,

  search = "",

  productId,

  variantStatus,

  sortBy = "createdAt",

  sortOrder = "desc",
}) => {
  // const where = {
  //   userId,
  // };

  const where = {
    userId,
  };

  if (warehouseId) {
    where.warehouseId = warehouseId;
  }

  // ======================================================
  // Search
  // ======================================================

  const trimmedSearch = String(search || "").trim();

  if (trimmedSearch) {
    const searchConditions = [
      {
        productVariant: {
          asin: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
      },
      {
        productVariant: {
          variantSku: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
      },
      {
        productVariant: {
          myntraSku: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
      },
      {
        productVariant: {
          fsnCode: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
      },
      {
        productVariant: {
          attributes: {
            some: {
              attributeValue: {
                contains: trimmedSearch,
                mode: "insensitive",
              },
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            productName: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            masterSku: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            asin: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            myntraSku: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            fsnCode: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            brand: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            category: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        productVariant: {
          product: {
            marketplace: {
              contains: trimmedSearch,
              mode: "insensitive",
            },
          },
        },
      },
      {
        warehouse: {
          warehouseName: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
      },
      {
        warehouse: {
          warehouseCode: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
      },
    ];

    if (/^\d+$/.test(trimmedSearch)) {
      const numericSearch = Number(trimmedSearch);
      if (Number.isSafeInteger(numericSearch) && numericSearch <= 2147483647) {
        searchConditions.push(
          { availableStock: numericSearch },
          { reservedStock: numericSearch },
          { incomingStock: numericSearch },
          { damagedStock: numericSearch },
          { reorderLevel: numericSearch },
        );
      }
    }

    if (trimmedSearch.toLowerCase() === "out of stock") {
      searchConditions.push({ availableStock: 0 });
    }

    where.OR = searchConditions;
  }

  // ======================================================
  // Product Filter
  // ======================================================

  if (productId) {
    where.productVariant = {
      ...(where.productVariant || {}),
      productId,
    };
  }

  // ======================================================
  // Variant Status Filter
  // ======================================================

  if (variantStatus !== undefined) {
    where.productVariant = {
      ...(where.productVariant || {}),
      isActive: variantStatus,
    };
  }

  // ======================================================
  // Marketplace Filter (MYNTRA | AMAZON | FLIPKART)
  // ======================================================

  const cleanMarketplace = String(marketplace || "").trim().toUpperCase();
  if (cleanMarketplace === "MYNTRA") {
    where.AND = [
      ...(where.AND || []),
      {
        OR: [
          { productVariant: { AND: [{ myntraSku: { not: null } }, { myntraSku: { not: "" } }] } },
          { productVariant: { product: { AND: [{ myntraSku: { not: null } }, { myntraSku: { not: "" } }] } } },
          { productVariant: { product: { marketplace: { contains: "myntra", mode: "insensitive" } } } },
        ],
      },
    ];
  } else if (cleanMarketplace === "AMAZON") {
    where.AND = [
      ...(where.AND || []),
      {
        OR: [
          { productVariant: { AND: [{ asin: { not: null } }, { asin: { not: "" } }] } },
          { productVariant: { product: { AND: [{ asin: { not: null } }, { asin: { not: "" } }] } } },
          { productVariant: { product: { marketplace: { contains: "amazon", mode: "insensitive" } } } },
        ],
      },
    ];
  } else if (cleanMarketplace === "FLIPKART") {
    where.AND = [
      ...(where.AND || []),
      {
        OR: [
          { productVariant: { AND: [{ fsnCode: { not: null } }, { fsnCode: { not: "" } }] } },
          { productVariant: { product: { AND: [{ fsnCode: { not: null } }, { fsnCode: { not: "" } }] } } },
          { productVariant: { product: { marketplace: { contains: "flipkart", mode: "insensitive" } } } },
        ],
      },
    ];
  } else if (cleanMarketplace && cleanMarketplace !== "ALL") {
    where.AND = [
      ...(where.AND || []),
      {
        productVariant: {
          product: {
            marketplace: {
              contains: String(marketplace).trim(),
              mode: "insensitive",
            },
          },
        },
      },
    ];
  }

  // ======================================================
  // Sorting
  // ======================================================

  // ======================================================
  // Sorting
  // ======================================================

  const allowedSortFields = [
    "createdAt",
    "updatedAt",
    "availableStock",
    "reservedStock",
    "incomingStock",
    "damagedStock",
    "reorderLevel",
  ];

  const finalSortBy = allowedSortFields.includes(sortBy) ? sortBy : "createdAt";

  const finalSortOrder = sortOrder === "asc" ? "asc" : "desc";

  let orderBy = {
    [finalSortBy]: finalSortOrder,
  };

  if (sortBy === "productName") {
    orderBy = {
      productVariant: {
        product: {
          productName: finalSortOrder,
        },
      },
    };
  } else if (sortBy === "variantSku") {
    orderBy = {
      productVariant: {
        variantSku: finalSortOrder,
      },
    };
  }

  // ======================================================
  // Pagination
  // ======================================================

  const currentPage = Math.max(Number(page) || 1, 1);
  const currentLimit = Math.max(Number(limit) || 10, 1);

  const skip = (currentPage - 1) * currentLimit;

  // ======================================================
  // Query
  // ======================================================

  const [inventories, total] = await prisma.$transaction([
    prisma.productInventory.findMany({
      where,

      ...(counting ? {
        select: {
          id: true, totalStock: true, availableStock: true, reservedStock: true,
          productVariant: { select: { id: true } },
          warehouse: { select: { id: true, warehouseName: true } },
        },
      } : { include: inventoryInclude }),
      skip,

      take: currentLimit,

      // Bulk-created inventory rows can share a timestamp across page boundaries.
      orderBy: [orderBy, { id: "asc" }],
    }),

    prisma.productInventory.count({
      where,
    }),
  ]);

  // ======================================================
  // Fallback: hydrate totalStock via raw SQL if Prisma client hasn't been regenerated yet
  if (inventories.length > 0 && inventories[0].totalStock === undefined) {
    const ids = inventories.map((i) => i.id);
    const totalRows = await prisma.$queryRawUnsafe(
      `SELECT "id", "totalStock" FROM "ProductInventory" WHERE "id" = ANY($1::text[])`,
      ids,
    );
    const totalById = new Map(
      totalRows.map((r) => [r.id, Number(r.totalStock ?? 0)]),
    );
    for (const inv of inventories) {
      inv.totalStock = totalById.get(inv.id) ?? inv.availableStock ?? 0;
    }
  }

  // Response
  // ======================================================

  return {
    inventories,

    pagination: {
      total,

      page: currentPage,
      limit: currentLimit,

      totalPages: Math.ceil(total / currentLimit),
    },
  };
};
