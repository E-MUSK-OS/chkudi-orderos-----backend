import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createSetMaking,
  deleteSetMaking,
  getSetMakings,
  submitSetMakingStockIn,
  updateSetMaking,
} from "../controllers/setMaking.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getSetMakings);
router.post("/", createSetMaking);
router.post("/stock-in", submitSetMakingStockIn);
router.put("/:id", updateSetMaking);
router.delete("/:id", deleteSetMaking);

export default router;
