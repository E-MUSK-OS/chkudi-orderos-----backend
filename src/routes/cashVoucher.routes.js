import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import {
  getCashVouchers,
  getCashVoucherById,
  getNextCashVoucherNo,
  getCashBooks,
  createCashVoucher,
  updateCashVoucher,
  deleteCashVoucher,
  exportCashVouchers,
} from "../controllers/cashVoucher.controller.js";

const router = Router();
const RESOURCE_ID = "account/vouchers/cash-vouchers";

router.use(verifyJWT);

router.get("/next-no", requirePermission(RESOURCE_ID, "read"), getNextCashVoucherNo);
router.get("/cash-books", requirePermission(RESOURCE_ID, "read"), getCashBooks);
router.get("/export", requirePermission(RESOURCE_ID, "read"), exportCashVouchers);

router
  .route("/")
  .get(requirePermission(RESOURCE_ID, "read"), getCashVouchers)
  .post(requirePermission(RESOURCE_ID, "create"), createCashVoucher);

router
  .route("/:id")
  .get(requirePermission(RESOURCE_ID, "read"), getCashVoucherById)
  .put(requirePermission(RESOURCE_ID, "update"), updateCashVoucher)
  .delete(requirePermission(RESOURCE_ID, "delete"), deleteCashVoucher);

export default router;
