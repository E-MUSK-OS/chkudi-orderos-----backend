import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getMaterialRemnantStockController,
  toggleRemnantBasketFullController,
} from "../controllers/materialRemnantStock.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getMaterialRemnantStockController);
router.patch("/basket-full", toggleRemnantBasketFullController);

export default router;
