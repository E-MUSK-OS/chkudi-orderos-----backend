import prisma from "../config/prisma.js";
import {
  createPurchaseChallanService,
  getPurchaseChallansService,
  getPurchaseChallanByIdService,
  updatePurchaseChallanService,
  deletePurchaseChallanService,
  getNextPurchaseChallanNoService,
  searchProductSkusService,
  getSupplierPendingOrdersService,
  exportPurchaseChallansToExcel,
  exportPurchaseSkuWiseToExcel,
  exportPurchaseBlankFormatExcel,
} from "../services/purchaseChallan.service.js";
import {
  createPurchaseChallanSchema,
  updatePurchaseChallanSchema,
} from "../validations/purchaseChallan.validation.js";
import { parseAndValidatePurchaseChallanExcel } from "../utils/profileExcelImports.js";

export const getNextPurchaseChallanNo = async (req, res, next) => {
  try {
    const nextNo = await getNextPurchaseChallanNoService(req.user.id);
    return res.status(200).json({
      success: true,
      data: { nextChallanNo: nextNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createPurchaseChallan = async (req, res, next) => {
  try {
    const data = createPurchaseChallanSchema.parse(req.body);
    const challan = await createPurchaseChallanService(req.user.id, data);

    return res.status(201).json({
      success: true,
      message: "Purchase Challan created successfully.",
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllPurchaseChallans = async (req, res, next) => {
  try {
    const result = await getPurchaseChallansService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result.challans,
      meta: {
        total: result.total,
        totalSumQty: result.totalSumQty ?? 0,
        page: result.page,
        limit: result.limit,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getPurchaseChallanById = async (req, res, next) => {
  try {
    const challan = await getPurchaseChallanByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const updatePurchaseChallan = async (req, res, next) => {
  try {
    const data = updatePurchaseChallanSchema.parse(req.body);
    const challan = await updatePurchaseChallanService(req.params.id, req.user.id, data);

    return res.status(200).json({
      success: true,
      message: "Purchase Challan updated successfully.",
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const deletePurchaseChallan = async (req, res, next) => {
  try {
    await deletePurchaseChallanService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Purchase Challan deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const searchProductSkus = async (req, res, next) => {
  try {
    const skus = await searchProductSkusService(req.user.id, req.query.q);
    return res.status(200).json({
      success: true,
      data: skus,
    });
  } catch (error) {
    next(error);
  }
};

export const getSupplierPendingOrders = async (req, res, next) => {
  try {
    const supplierId = req.params.supplierId || req.query.supplierId;
    const orders = await getSupplierPendingOrdersService(req.user.id, supplierId);
    return res.status(200).json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
};

export const downloadChallansExcel = async (req, res, next) => {
  try {
    const workbook = await exportPurchaseChallansToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=Purchase_Challans_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

export const downloadSkuWiseExcel = async (req, res, next) => {
  try {
    const workbook = await exportPurchaseSkuWiseToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=Purchase_Challans_SKU_Wise_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

export const downloadBlankFormatExcel = async (req, res, next) => {
  try {
    const workbook = await exportPurchaseBlankFormatExcel();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=Purchase_Challan_Template.xlsx"
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

export const importPurchaseChallansFromExcel = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: "No Excel file uploaded.",
      });
    }
    const validRows = parseAndValidatePurchaseChallanExcel(req.file.buffer);

    const explicitChallanNos = validRows
      .map((r) => (r.challanNo ? r.challanNo.trim() : ""))
      .filter(Boolean);

    if (explicitChallanNos.length > 0) {
      const existingChallans = await prisma.purchaseChallan.findMany({
        where: { userId: req.user.id },
        select: { challanNo: true },
      });
      const existingSet = new Set(
        existingChallans.map((c) => String(c.challanNo || "").trim().toLowerCase())
      );
      const duplicateNos = [];
      const seenDup = new Set();
      for (const cNo of explicitChallanNos) {
        const lower = cNo.toLowerCase();
        if (existingSet.has(lower) && !seenDup.has(lower)) {
          seenDup.add(lower);
          duplicateNos.push(cNo);
        }
      }
      if (duplicateNos.length > 0) {
        const preview = duplicateNos.slice(0, 3).join(", ");
        const suffix = duplicateNos.length > 3 ? ` (+${duplicateNos.length - 3} more)` : "";
        return res.status(400).json({
          success: false,
          message: `Purchase Challan(s) [${preview}${suffix}] already exist in your database. Please use the Update section to modify existing challans or provide unique Challan Nos.`,
        });
      }
    }

    let defaultChallanNo = null;
    const grouped = new Map();
    for (const row of validRows) {
      let cNo = row.challanNo ? row.challanNo.trim() : "";
      if (!cNo) {
        if (!defaultChallanNo) {
          defaultChallanNo = await getNextPurchaseChallanNoService(req.user.id);
        }
        cNo = defaultChallanNo;
      }
      const key = cNo.toLowerCase();
      if (!grouped.has(key)) {
        grouped.set(key, { challanNo: cNo, items: [] });
      }
      grouped.get(key).items.push({
        sku: row.sku,
        name: row.name || row.sku,
        orderedQty: row.orderedQty ?? 0,
        receivedQty: row.receivedQty ?? 1,
        rate: row.rate ?? 0,
        poNo: row.poNo,
        receivedDate: row.receivedDate,
        remarks: row.remarks,
      });
    }

    const entries = [...grouped.values()];
    await Promise.all(
      entries.map(({ challanNo, items: rawItems }) => {
        const items = rawItems.map((it, idx) => {
          const orderedQty = Math.round(Number(it.orderedQty ?? 0));
          const receivedQty = Math.round(Number(it.receivedQty ?? 1));
          const rate = Number(it.rate ?? 0);
          return {
            itemNo: idx + 1,
            sku: it.sku,
            name: it.name || it.sku,
            orderedQty,
            receivedQty,
            rate,
            amount: receivedQty * rate,
            poNo: it.poNo,
            receivedDate: it.receivedDate,
            remarks: it.remarks,
            printBarcode: true,
          };
        });
        return createPurchaseChallanService(req.user.id, {
          challanNo,
          supplierName: "General Supplier",
          challanDate: rawItems[0]?.receivedDate || new Date().toISOString(),
          challanFor: "Purchase",
          stockIn: "General",
          items,
        });
      })
    );
    const createdCount = entries.length;

    return res.status(200).json({
      success: true,
      message: `Successfully imported ${createdCount} purchase challan(s) (${validRows.length} item(s)).`,
      data: { createdCount, itemCount: validRows.length },
    });
  } catch (error) {
    if (error?.statusCode && error.statusCode < 500) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    next(error);
  }
};
