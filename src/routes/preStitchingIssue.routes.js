import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreStitchingIssue,
  deletePreStitchingIssue,
  getPreStitchingIssues,
  updatePreStitchingIssue,
} from "../controllers/preStitchingIssue.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getPreStitchingIssues);
router.post("/", createPreStitchingIssue);
router.put("/:id", updatePreStitchingIssue);
router.delete("/:id", deletePreStitchingIssue);

export default router;
