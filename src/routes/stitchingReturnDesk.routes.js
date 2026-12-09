import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createStitchingReturnDesk,
  deleteStitchingReturnDesk,
  getStitchingReturnDesk,
} from "../controllers/stitchingReturnDesk.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getStitchingReturnDesk);
router.post("/", createStitchingReturnDesk);
router.delete("/:id", deleteStitchingReturnDesk);

export default router;
