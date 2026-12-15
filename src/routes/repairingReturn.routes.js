import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createRepairingReturn,
  deleteRepairingReturn,
  getRepairingReturns,
  updateRepairingReturn,
} from "../controllers/repairingReturn.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getRepairingReturns);
router.post("/", createRepairingReturn);
router.put("/:id", updateRepairingReturn);
router.delete("/:id", deleteRepairingReturn);

export default router;
