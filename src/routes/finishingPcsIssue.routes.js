import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { createFinishingPcsIssue, deleteFinishingPcsIssue, getFinishingPcsIssues } from "../controllers/finishingPcsIssue.controller.js";

const router = express.Router();
router.use(verifyJWT);
router.get("/", getFinishingPcsIssues);
router.post("/", createFinishingPcsIssue);
router.delete("/:id", deleteFinishingPcsIssue);
export default router;
