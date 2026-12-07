import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getCuttingLayerReturns,
  createCuttingLayerReturn,
  updateCuttingLayerReturn,
  deleteCuttingLayerReturn,
} from "../controllers/cuttingLayerReturn.controller.js";

const router = Router();

router.get("/", verifyJWT, getCuttingLayerReturns);
router.post("/", verifyJWT, createCuttingLayerReturn);
router.put("/:id", verifyJWT, updateCuttingLayerReturn);
router.delete("/:id", verifyJWT, deleteCuttingLayerReturn);

export default router;
