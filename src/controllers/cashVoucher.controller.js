import { cashVoucherService } from "../services/cashVoucher.service.js";
import {
  createCashVoucherSchema,
  updateCashVoucherSchema,
} from "../validations/cashVoucher.validation.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";

export const getCashVouchers = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const result = await cashVoucherService.list(workspaceUserId, req.query);
    return res.status(200).json({
      success: true,
      message: "Cash vouchers fetched successfully.",
      data: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: Math.ceil(result.total / (result.limit || 10)),
        totalPaymentSum: result.totalPaymentSum,
        totalReceiptSum: result.totalReceiptSum,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getCashVoucherById = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const voucher = await cashVoucherService.getById(req.params.id, workspaceUserId);
    return res.status(200).json({
      success: true,
      data: voucher,
    });
  } catch (error) {
    next(error);
  }
};

export const getNextCashVoucherNo = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const allowedTypes = ["Payment", "Advanced Payment", "Receipt", "Advance Receipt"];
    const entryType = allowedTypes.includes(req.query.entryType)
      ? req.query.entryType
      : "Payment";
    const result = await cashVoucherService.getNextVoucherNo(workspaceUserId, entryType);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getCashBooks = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const userIds = Array.from(new Set([req.user?.id, workspaceUserId].filter(Boolean)));
    const books = await cashVoucherService.getCashBooks(userIds);
    return res.status(200).json({
      success: true,
      data: books,
    });
  } catch (error) {
    next(error);
  }
};

export const createCashVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const parsed = createCashVoucherSchema.parse(req.body);
    const created = await cashVoucherService.create(workspaceUserId, parsed, req.user);
    return res.status(201).json({
      success: true,
      message: "Cash voucher created successfully.",
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

export const updateCashVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const parsed = updateCashVoucherSchema.parse(req.body);
    const updated = await cashVoucherService.update(req.params.id, workspaceUserId, parsed);
    return res.status(200).json({
      success: true,
      message: "Cash voucher updated successfully.",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteCashVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    await cashVoucherService.remove(req.params.id, workspaceUserId);
    return res.status(200).json({
      success: true,
      message: "Cash voucher deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportCashVouchers = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const buffer = await cashVoucherService.exportToExcel(workspaceUserId, req.query);
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename=cashvouchers-${today}.xlsx`);
    return res.send(Buffer.from(buffer));
  } catch (error) {
    next(error);
  }
};
