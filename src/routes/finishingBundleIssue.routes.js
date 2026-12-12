import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createFinishingBundleIssue,
  deleteFinishingBundleIssue,
  getFinishingBundleIssues,
  updateFinishingBundleIssue,
} from "../controllers/finishingBundleIssue.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getFinishingBundleIssues);
router.post("/", createFinishingBundleIssue);
router.put("/:id", updateFinishingBundleIssue);
router.delete("/:id", deleteFinishingBundleIssue);

export default router;
