import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreFinishingReturn,
  deletePreFinishingReturn,
  getPreFinishingReturns,
  updatePreFinishingReturn,
} from "../controllers/preFinishingReturn.controller.js";

const router = Router();
router.get("/", verifyJWT, getPreFinishingReturns);
router.post("/", verifyJWT, createPreFinishingReturn);
router.put("/:id", verifyJWT, updatePreFinishingReturn);
router.delete("/:id", verifyJWT, deletePreFinishingReturn);

export default router;
