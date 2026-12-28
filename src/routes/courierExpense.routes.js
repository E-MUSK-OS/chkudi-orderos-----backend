import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  getCourierExpenses,
  getCourierExpenseById,
  createCourierExpense,
  updateCourierExpense,
  deleteCourierExpense,
  downloadSellerShippingOrders,
  uploadCourierExpenseSheet,
} from "../controllers/courierExpense.controller.js";

const router = Router();

router.get("/", verifyJWT, getCourierExpenses);
router.get("/download-orders", verifyJWT, downloadSellerShippingOrders);
router.get("/:id", verifyJWT, getCourierExpenseById);
router.post("/upload-sheet", verifyJWT, excelUpload.single("file"), uploadCourierExpenseSheet);
router.post("/", verifyJWT, createCourierExpense);
router.put("/:id", verifyJWT, updateCourierExpense);
router.delete("/:id", verifyJWT, deleteCourierExpense);

export default router;
