import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createStitchingReturn,
  deleteStitchingReturn,
  getStitchingReturns,
  updateStitchingReturn,
} from "../controllers/stitchingReturn.controller.js";

const router = Router();

router.get("/", verifyJWT, getStitchingReturns);
router.post("/", verifyJWT, createStitchingReturn);
router.put("/:id", verifyJWT, updateStitchingReturn);
router.delete("/:id", verifyJWT, deleteStitchingReturn);

export default router;
