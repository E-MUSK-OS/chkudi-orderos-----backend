import { bankVoucherService } from "../services/bankVoucher.service.js";
import {
  createBankVoucherSchema,
  updateBankVoucherSchema,
} from "../validations/bankVoucher.validation.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";

export const getBankVouchers = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const result = await bankVoucherService.list(workspaceUserId, req.query);
    return res.status(200).json({
      success: true,
      message: "Bank vouchers fetched successfully.",
      data: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: Math.ceil(result.total / (result.limit || 20)),
        totalPaymentSum: result.totalPaymentSum,
        totalReceiptSum: result.totalReceiptSum,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getBankVoucherById = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const voucher = await bankVoucherService.getById(req.params.id, workspaceUserId);
    return res.status(200).json({
      success: true,
      data: voucher,
    });
  } catch (error) {
    next(error);
  }
};

export const getNextBankVoucherNo = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const allowedTypes = ["Payment", "Advanced Payment", "Receipt", "Advance Receipt"];
    const entryType = allowedTypes.includes(req.query.entryType)
      ? req.query.entryType
      : "Payment";
    const result = await bankVoucherService.getNextVoucherNo(workspaceUserId, entryType);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getBankBooks = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const userIds = Array.from(new Set([req.user?.id, workspaceUserId].filter(Boolean)));
    const books = await bankVoucherService.getBankBooks(userIds);
    return res.status(200).json({
      success: true,
      data: books,
    });
  } catch (error) {
    next(error);
  }
};

export const createBankVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const parsed = createBankVoucherSchema.parse(req.body);
    const created = await bankVoucherService.create(workspaceUserId, parsed, req.user);
    return res.status(201).json({
      success: true,
      message: "Bank voucher created successfully.",
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

export const updateBankVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const parsed = updateBankVoucherSchema.parse(req.body);
    const updated = await bankVoucherService.update(req.params.id, workspaceUserId, parsed);
    return res.status(200).json({
      success: true,
      message: "Bank voucher updated successfully.",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteBankVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    await bankVoucherService.remove(req.params.id, workspaceUserId);
    return res.status(200).json({
      success: true,
      message: "Bank voucher deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const uploadSalaryReport = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const result = await bankVoucherService.uploadSalaryReport(
      workspaceUserId,
      req.file?.buffer,
      {
        bankBookName: req.body.bankBookName,
        bankBookId: req.body.bankBookId,
        bankName: req.body.bankName,
      },
      req.user
    );
    return res.status(201).json({
      success: true,
      message: `${result.importedCount} salary voucher(s) imported successfully.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const exportBankVouchers = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const buffer = await bankVoucherService.exportExcel(workspaceUserId, req.query);
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="bankvouchers-${today}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (error) {
    next(error);
  }
};
