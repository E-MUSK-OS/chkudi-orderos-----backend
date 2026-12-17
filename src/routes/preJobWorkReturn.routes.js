import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createPreJobWorkReturn,
  deletePreJobWorkReturn,
  getPreJobWorkReturns,
  updatePreJobWorkReturn,
} from "../controllers/preJobWorkReturn.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getPreJobWorkReturns);
router.post("/", createPreJobWorkReturn);
router.put("/:id", updatePreJobWorkReturn);
router.delete("/:id", deletePreJobWorkReturn);

export default router;
