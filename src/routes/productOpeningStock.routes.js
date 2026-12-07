import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  listProductOpeningStocks,
  saveProductOpeningStock,
  updateProductOpeningStock,
  deleteProductOpeningStock,
} from "../controllers/productOpeningStock.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/", listProductOpeningStocks);
router.post("/", saveProductOpeningStock);
router.put("/:id", updateProductOpeningStock);
router.delete("/:id", deleteProductOpeningStock);

export default router;
