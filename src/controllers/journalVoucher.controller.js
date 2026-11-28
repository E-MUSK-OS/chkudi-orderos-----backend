import { journalVoucherService } from "../services/journalVoucher.service.js";
import {
  createJournalVoucherSchema,
  updateJournalVoucherSchema,
} from "../validations/journalVoucher.validation.js";
import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";

export const getJournalVouchers = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const result = await journalVoucherService.list(workspaceUserId, req.query);
    return res.status(200).json({
      success: true,
      message: "Journal vouchers fetched successfully.",
      data: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: Math.ceil(result.total / (result.limit || 10)),
        totalAmountSum: result.totalAmountSum,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getJournalVoucherById = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const voucher = await journalVoucherService.getById(req.params.id, workspaceUserId);
    return res.status(200).json({
      success: true,
      data: voucher,
    });
  } catch (error) {
    next(error);
  }
};

export const getNextJournalVoucherNo = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const result = await journalVoucherService.getNextVoucherNo(workspaceUserId);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const createJournalVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const parsed = createJournalVoucherSchema.parse(req.body);
    const created = await journalVoucherService.create(workspaceUserId, parsed, req.user);
    return res.status(201).json({
      success: true,
      message: "Journal voucher created successfully.",
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

export const updateJournalVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const parsed = updateJournalVoucherSchema.parse(req.body);
    const updated = await journalVoucherService.update(req.params.id, workspaceUserId, parsed);
    return res.status(200).json({
      success: true,
      message: "Journal voucher updated successfully.",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteJournalVoucher = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    await journalVoucherService.remove(req.params.id, workspaceUserId);
    return res.status(200).json({
      success: true,
      message: "Journal voucher deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportJournalVouchers = async (req, res, next) => {
  try {
    const workspaceUserId = resolveWorkspaceSuperAdminId(req.user);
    const buffer = await journalVoucherService.exportExcel(workspaceUserId, req.query);
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="journalvouchers-${today}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (error) {
    next(error);
  }
};
