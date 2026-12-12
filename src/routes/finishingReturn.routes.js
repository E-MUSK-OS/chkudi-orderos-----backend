import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { createFinishingReturn, deleteFinishingReturn, getFinishingReturns } from "../controllers/finishingReturn.controller.js";

const router = express.Router();
router.use(verifyJWT);
router.get("/", getFinishingReturns);
router.post("/", createFinishingReturn);
router.delete("/:id", deleteFinishingReturn);

export default router;
