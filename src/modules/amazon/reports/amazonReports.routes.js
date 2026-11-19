import { Router } from "express";
import { verifyJWT } from "../../../middleware/auth.middleware.js";
import {
  createReportJobController,
  getReportJobsController,
  getReportJobByIdController,
} from "./amazonReports.controller.js";

const router = Router();

router.use(verifyJWT);

// Create report job
router.post("/create", createReportJobController);

// List report jobs
router.get("/jobs", getReportJobsController);

// Get / poll report job status
router.get("/jobs/:id", getReportJobByIdController);

export default router;
