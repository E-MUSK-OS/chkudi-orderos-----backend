import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  deleteRepairingPenalty,
  getRepairingPenalties,
} from "../controllers/repairingPenalty.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getRepairingPenalties);
router.delete("/:id", deleteRepairingPenalty);

export default router;
