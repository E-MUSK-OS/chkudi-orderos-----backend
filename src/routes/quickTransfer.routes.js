import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createQuickTransfer,
  deleteQuickTransfer,
  getQuickTransfers,
} from "../controllers/quickTransfer.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getQuickTransfers);
router.post("/", createQuickTransfer);
router.delete("/:id", deleteQuickTransfer);

export default router;
