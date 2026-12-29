import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPurchaseIndraft,
  deletePurchaseIndraft,
  getPurchaseIndrafts,
  updatePurchaseIndraft,
} from "../controllers/purchaseIndraft.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPurchaseIndrafts);
router.post("/", createPurchaseIndraft);
router.put("/:id", updatePurchaseIndraft);
router.delete("/:id", deletePurchaseIndraft);

export default router;
