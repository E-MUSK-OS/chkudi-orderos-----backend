import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createRepairingIssue,
  deleteRepairingIssue,
  getRepairingIssues,
  updateRepairingIssue,
} from "../controllers/repairingIssue.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getRepairingIssues);
router.post("/", createRepairingIssue);
router.put("/:id", updateRepairingIssue);
router.delete("/:id", deleteRepairingIssue);

export default router;
