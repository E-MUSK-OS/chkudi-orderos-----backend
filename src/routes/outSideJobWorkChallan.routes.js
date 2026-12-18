import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getOutSideJobWorkChallans,
  getOutSideJobWorkChallanById,
  createOutSideJobWorkChallan,
  updateOutSideJobWorkChallan,
  deleteOutSideJobWorkChallan,
} from "../controllers/outSideJobWorkChallan.controller.js";

const router = Router();

router.use(verifyJWT);
router.get("/", getOutSideJobWorkChallans);
router.get("/:id", getOutSideJobWorkChallanById);
router.post("/", createOutSideJobWorkChallan);
router.put("/:id", updateOutSideJobWorkChallan);
router.delete("/:id", deleteOutSideJobWorkChallan);

export default router;
