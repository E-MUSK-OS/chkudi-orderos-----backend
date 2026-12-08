import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createStitchingIssue,
  deleteStitchingIssue,
  getStitchingIssues,
  updateStitchingIssue,
} from "../controllers/stitchingIssue.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getStitchingIssues);
router.post("/", createStitchingIssue);
router.put("/:id", updateStitchingIssue);
router.delete("/:id", deleteStitchingIssue);

export default router;
