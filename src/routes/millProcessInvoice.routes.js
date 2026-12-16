import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createMillProcessInvoice,
  deleteMillProcessInvoice,
  getMillProcessInvoices,
  updateMillProcessInvoice,
} from "../controllers/millProcessInvoice.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getMillProcessInvoices);
router.post("/", createMillProcessInvoice);
router.put("/:id", updateMillProcessInvoice);
router.delete("/:id", deleteMillProcessInvoice);

export default router;
