import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createFinishingReturnDesk,
  deleteFinishingReturnDesk,
  getFinishingReturnDesk,
} from "../controllers/finishingReturnDesk.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getFinishingReturnDesk);
router.post("/", createFinishingReturnDesk);
router.delete("/:id", deleteFinishingReturnDesk);

export default router;
