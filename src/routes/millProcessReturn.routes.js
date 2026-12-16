import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createMillProcessReturn,
  deleteMillProcessReturn,
  getMillProcessReturns,
  updateMillProcessReturn,
} from "../controllers/millProcessReturn.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getMillProcessReturns);
router.post("/", createMillProcessReturn);
router.put("/:id", updateMillProcessReturn);
router.delete("/:id", deleteMillProcessReturn);

export default router;
