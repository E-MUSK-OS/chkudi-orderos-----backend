import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreFinishingIssue,
  deletePreFinishingIssue,
  getPreFinishingIssues,
  updatePreFinishingIssue,
} from "../controllers/preFinishingIssue.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getPreFinishingIssues);
router.post("/", createPreFinishingIssue);
router.put("/:id", updatePreFinishingIssue);
router.delete("/:id", deletePreFinishingIssue);

export default router;
