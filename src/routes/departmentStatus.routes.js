import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { getDepartmentStatusController } from "../controllers/departmentStatus.controller.js";

const router = express.Router();

router.use(verifyJWT);

router.get("/", getDepartmentStatusController);

export default router;
