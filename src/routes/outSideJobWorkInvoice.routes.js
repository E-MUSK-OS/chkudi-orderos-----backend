import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createOutSideJobWorkInvoice,
  deleteOutSideJobWorkInvoice,
  getOutSideJobWorkInvoices,
  updateOutSideJobWorkInvoice,
} from "../controllers/outSideJobWorkInvoice.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getOutSideJobWorkInvoices);
router.post("/", createOutSideJobWorkInvoice);
router.put("/:id", updateOutSideJobWorkInvoice);
router.delete("/:id", deleteOutSideJobWorkInvoice);

export default router;
