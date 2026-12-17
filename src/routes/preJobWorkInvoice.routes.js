import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreJobWorkInvoice,
  deletePreJobWorkInvoice,
  getPreJobWorkInvoices,
  updatePreJobWorkInvoice,
} from "../controllers/preJobWorkInvoice.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPreJobWorkInvoices);
router.post("/", createPreJobWorkInvoice);
router.put("/:id", updatePreJobWorkInvoice);
router.delete("/:id", deletePreJobWorkInvoice);

export default router;
