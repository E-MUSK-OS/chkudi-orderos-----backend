import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createSubStitchingReadyToReturn,
  deleteSubStitchingReadyToReturn,
  getSubStitchingReadyToReturn,
  updateSubStitchingReadyToReturn,
} from "../controllers/subStitchingReadyToReturn.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getSubStitchingReadyToReturn);
router.post("/", createSubStitchingReadyToReturn);
router.put("/:id", updateSubStitchingReadyToReturn);
router.delete("/:id", deleteSubStitchingReadyToReturn);

export default router;
