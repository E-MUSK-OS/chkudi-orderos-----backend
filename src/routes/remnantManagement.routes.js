import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  listRemnantInwards,
  listRemnantBaskets,
  createRemnantBasket,
  toggleRemnantBasketFull,
  createRemnantInward,
  updateRemnantInwardQty,
  deleteRemnantInward,
  listRemnantOutwards,
  createRemnantOutward,
  updateRemnantOutwardQty,
  deleteRemnantOutward,
} from "../controllers/remnantManagement.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/inwards", listRemnantInwards);
router.post("/inwards", createRemnantInward);
router.put("/inwards/:id", updateRemnantInwardQty);
router.delete("/inwards/:id", deleteRemnantInward);

router.get("/outwards", listRemnantOutwards);
router.post("/outwards", createRemnantOutward);
router.put("/outwards/:id", updateRemnantOutwardQty);
router.delete("/outwards/:id", deleteRemnantOutward);

router.get("/baskets", listRemnantBaskets);
router.post("/baskets", createRemnantBasket);
router.patch("/baskets/:id/toggle-full", toggleRemnantBasketFull);

export default router;
