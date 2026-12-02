import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getSellerDiscounts,
  createSellerDiscount,
  updateSellerDiscount,
  deleteSellerDiscount,
} from "../controllers/sellerDiscount.controller.js";

const router = Router();

router.get("/", verifyJWT, getSellerDiscounts);
router.post("/", verifyJWT, createSellerDiscount);
router.put("/:id", verifyJWT, updateSellerDiscount);
router.delete("/:id", verifyJWT, deleteSellerDiscount);

export default router;
