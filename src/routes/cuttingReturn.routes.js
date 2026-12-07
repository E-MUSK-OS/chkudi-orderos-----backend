import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getCuttingReturns,
  createCuttingReturn,
  updateCuttingReturn,
  deleteCuttingReturn,
} from "../controllers/cuttingReturn.controller.js";

const router = Router();

router.get("/", verifyJWT, getCuttingReturns);
router.post("/", verifyJWT, createCuttingReturn);
router.put("/:id", verifyJWT, updateCuttingReturn);
router.delete("/:id", verifyJWT, deleteCuttingReturn);

export default router;
