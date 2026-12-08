import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreStitchingReturn,
  deletePreStitchingReturn,
  getPreStitchingReturns,
  updatePreStitchingReturn,
} from "../controllers/preStitchingReturn.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getPreStitchingReturns);
router.post("/", createPreStitchingReturn);
router.put("/:id", updatePreStitchingReturn);
router.delete("/:id", deletePreStitchingReturn);

export default router;
