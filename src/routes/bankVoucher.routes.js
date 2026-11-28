import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  getBankVouchers,
  getBankVoucherById,
  getNextBankVoucherNo,
  getBankBooks,
  createBankVoucher,
  updateBankVoucher,
  deleteBankVoucher,
  uploadSalaryReport,
  exportBankVouchers,
} from "../controllers/bankVoucher.controller.js";

const router = Router();
const RESOURCE_ID = "account/vouchers/bank-vouchers";

router.use(verifyJWT);

router.get("/next-no", requirePermission(RESOURCE_ID, "read"), getNextBankVoucherNo);
router.get("/bank-books", requirePermission(RESOURCE_ID, "read"), getBankBooks);
router.get("/export", requirePermission(RESOURCE_ID, "read"), exportBankVouchers);
router.post(
  "/upload-salary-report",
  requirePermission(RESOURCE_ID, "create"),
  excelUpload.single("file"),
  uploadSalaryReport
);

router
  .route("/")
  .get(requirePermission(RESOURCE_ID, "read"), getBankVouchers)
  .post(requirePermission(RESOURCE_ID, "create"), createBankVoucher);

router
  .route("/:id")
  .get(requirePermission(RESOURCE_ID, "read"), getBankVoucherById)
  .put(requirePermission(RESOURCE_ID, "update"), updateBankVoucher)
  .delete(requirePermission(RESOURCE_ID, "delete"), deleteBankVoucher);

export default router;
