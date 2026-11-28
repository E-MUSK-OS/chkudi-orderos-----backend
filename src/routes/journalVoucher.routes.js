import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import {
  getJournalVouchers,
  getJournalVoucherById,
  getNextJournalVoucherNo,
  createJournalVoucher,
  updateJournalVoucher,
  deleteJournalVoucher,
  exportJournalVouchers,
} from "../controllers/journalVoucher.controller.js";

const router = Router();
const RESOURCE_ID = "account/vouchers/journal-vouchers";

router.use(verifyJWT);

router.get("/next-no", requirePermission(RESOURCE_ID, "read"), getNextJournalVoucherNo);
router.get("/export", requirePermission(RESOURCE_ID, "read"), exportJournalVouchers);

router
  .route("/")
  .get(requirePermission(RESOURCE_ID, "read"), getJournalVouchers)
  .post(requirePermission(RESOURCE_ID, "create"), createJournalVoucher);

router
  .route("/:id")
  .get(requirePermission(RESOURCE_ID, "read"), getJournalVoucherById)
  .put(requirePermission(RESOURCE_ID, "update"), updateJournalVoucher)
  .delete(requirePermission(RESOURCE_ID, "delete"), deleteJournalVoucher);

export default router;
