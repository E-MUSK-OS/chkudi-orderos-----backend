import prisma from "../config/prisma.js";
import ExcelJS from "exceljs";

function formatDdMmYyyy(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export async function getProductMappingDetailsRepo(userId, filters = {}) {
  const partyName = String(filters.partyName || "").trim();
  const search = String(filters.search || "").trim();
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.max(1, Number(filters.limit) || 10);

  const where = {
    userId,
    ...(partyName && partyName !== "All"
      ? { webStore: { equals: partyName, mode: "insensitive" } }
      : {}),
    ...(search
      ? {
          OR: [
            { marketplaceSubSku: { contains: search, mode: "insensitive" } },
            { productSkus: { contains: search, mode: "insensitive" } },
            { webStore: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, records, allParties, productVariants] = await Promise.all([
    prisma.uploadMapping.count({ where }),
    prisma.uploadMapping.findMany({
      where,
      include: {
        user: {
          select: { fullName: true, username: true },
        },
      },
      orderBy: { addDate: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.uploadMapping.findMany({
      where: { userId },
      select: { webStore: true },
      distinct: ["webStore"],
      orderBy: { webStore: "asc" },
    }),
    prisma.productVariant.findMany({
      where: { userId },
      select: { variantSku: true },
      take: 1000,
      orderBy: { variantSku: "asc" },
    }),
  ]);

  const items = records.map((r) => ({
    id: r.id,
    partyName: r.webStore,
    partyProductSku: r.marketplaceSubSku,
    productSku: r.productSkus,
    addDate: r.addDate,
    addedBy: r.user?.fullName || r.user?.username || "Admin",
  }));

  const parties = allParties
    .map((p) => String(p.webStore || "").trim())
    .filter(Boolean);

  const skuSet = new Set(
    productVariants.map((v) => String(v.variantSku || "").trim()).filter(Boolean)
  );
  for (const r of records) {
    if (r.productSkus) skuSet.add(String(r.productSkus).trim());
  }

  return {
    items,
    parties,
    productSkus: Array.from(skuSet).sort(),
    meta: {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function exportProductMappingDetailsExcelRepo(userId, filters = {}) {
  const partyName = String(filters.partyName || "").trim();
  const search = String(filters.search || "").trim();

  const where = {
    userId,
    ...(partyName && partyName !== "All"
      ? { webStore: { equals: partyName, mode: "insensitive" } }
      : {}),
    ...(search
      ? {
          OR: [
            { marketplaceSubSku: { contains: search, mode: "insensitive" } },
            { productSkus: { contains: search, mode: "insensitive" } },
            { webStore: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const records = await prisma.uploadMapping.findMany({
    where,
      include: {
        user: {
          select: { fullName: true, username: true },
        },
      },
    orderBy: { addDate: "desc" },
  });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Product Mapping Details");

  ws.columns = [
    { header: "PartyProductSKU", key: "partyProductSku", width: 24 },
    { header: "ProductSKU", key: "productSku", width: 38 },
    { header: "AddDate", key: "addDate", width: 16 },
    { header: "UserName", key: "userName", width: 20 },
  ];

  for (const r of records) {
    ws.addRow({
      partyProductSku: r.marketplaceSubSku || "",
      productSku: r.productSkus || "",
      addDate: formatDdMmYyyy(r.addDate),
      userName: r.user?.fullName || r.user?.username || "Admin",
    });
  }

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF4472C4" },
  };

  return wb.xlsx.writeBuffer();
}

export async function updateProductMappingDetailRepo(userId, id, productSku) {
  const existing = await prisma.uploadMapping.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Product mapping record not found.");
  }
  const updated = await prisma.uploadMapping.update({
    where: { id },
    data: { productSkus: String(productSku || "").trim() },
  });
  return updated;
}

export async function deleteProductMappingDetailRepo(userId, id) {
  const existing = await prisma.uploadMapping.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new Error("Product mapping record not found.");
  }
  await prisma.uploadMapping.delete({ where: { id } });
  return { deleted: true };
}
