import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createSubStitchingIssueReturn,
  deleteSubStitchingIssueReturn,
  getSubStitchingIssueReturns,
  updateSubStitchingIssueReturn,
} from "../controllers/subStitchingIssueReturn.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getSubStitchingIssueReturns);
router.post("/", createSubStitchingIssueReturn);
router.put("/:id", updateSubStitchingIssueReturn);
router.delete("/:id", deleteSubStitchingIssueReturn);

export default router;
