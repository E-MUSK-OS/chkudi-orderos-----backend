import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getPurchaseIndentHistory,
  getPurchaseIndents,
  updatePurchaseIndent,
} from "../controllers/purchaseIndent.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPurchaseIndents);
router.get("/history", getPurchaseIndentHistory);
router.put("/:id", updatePurchaseIndent);

export default router;
