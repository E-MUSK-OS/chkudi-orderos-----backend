import {
  createSalesChallanService,
  getSalesChallansService,
  getSalesChallanByIdService,
  updateSalesChallanService,
  deleteSalesChallanService,
  getNextChallanNoService,
  searchProductSkusService,
  getPartyPendingOrdersService,
  exportChallansToExcel,
  exportSkuWiseToExcel,
  exportBlankFormatExcel,
} from "../services/salesChallan.service.js";
import {
  createSalesChallanSchema,
  updateSalesChallanSchema,
} from "../validations/salesChallan.validation.js";
import { parseAndValidateSalesChallanExcel } from "../utils/profileExcelImports.js";

export const getNextChallanNo = async (req, res, next) => {
  try {
    const nextNo = await getNextChallanNoService(req.user.id);
    return res.status(200).json({
      success: true,
      data: { nextChallanNo: nextNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createSalesChallan = async (req, res, next) => {
  try {
    const data = createSalesChallanSchema.parse(req.body);
    const challan = await createSalesChallanService(req.user.id, data);

    return res.status(201).json({
      success: true,
      message: "Sales Challan created successfully.",
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllSalesChallans = async (req, res, next) => {
  try {
    const result = await getSalesChallansService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result.challans,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalQuantity: result.totalQuantity,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getSalesChallanById = async (req, res, next) => {
  try {
    const challan = await getSalesChallanByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const updateSalesChallan = async (req, res, next) => {
  try {
    const data = updateSalesChallanSchema.parse(req.body);
    const updated = await updateSalesChallanService(req.params.id, req.user.id, data);

    return res.status(200).json({
      success: true,
      message: "Sales Challan updated successfully.",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteSalesChallan = async (req, res, next) => {
  try {
    await deleteSalesChallanService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Sales Challan deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const searchProductSkus = async (req, res, next) => {
  try {
    const search = req.query.q || req.query.search || "";
    const results = await searchProductSkusService(req.user.id, search);
    return res.status(200).json({
      success: true,
      data: results,
    });
  } catch (error) {
    next(error);
  }
};

export const getPartyPendingOrders = async (req, res, next) => {
  try {
    const partyId = req.params.partyId || req.query.partyId;
    const orders = await getPartyPendingOrdersService(req.user.id, partyId);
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
    const buffer = await exportChallansToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="sales_challans_${Date.now()}.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};

export const downloadSkuWiseExcel = async (req, res, next) => {
  try {
    const buffer = await exportSkuWiseToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="sales_challans_sku_wise_${Date.now()}.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};

export const downloadBlankFormatExcel = async (req, res, next) => {
  try {
    const buffer = await exportBlankFormatExcel();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="challan_blank_format.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};

export const importSalesChallansFromExcel = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: "No Excel file uploaded.",
      });
    }
    const validRows = parseAndValidateSalesChallanExcel(req.file.buffer);
    const items = validRows.map((row, idx) => {
      const qty = Math.round(Number(row.quantity ?? 1));
      const rate = Number(row.rate ?? 0);
      return {
        itemNo: idx + 1,
        sku: row.sku,
        name: row.name || row.sku,
        deliveredQty: qty,
        quantity: qty,
        rate,
        amount: qty * rate,
        dispatchDate: row.dispatchDate,
        subCn: row.subCn,
        remarks: row.remarks,
        printBarcode: true,
      };
    });

    const challanNo = await getNextChallanNoService(req.user.id);
    await createSalesChallanService(req.user.id, {
      challanNo,
      partyName: "General Party",
      challanDate: validRows[0]?.dispatchDate || new Date().toISOString(),
      challanFor: "Sales",
      stockOutFrom: "General",
      items,
    });

    return res.status(200).json({
      success: true,
      message: `Successfully imported sales challan ${challanNo} (${items.length} item(s)).`,
      data: { challanNo, itemCount: items.length },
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
