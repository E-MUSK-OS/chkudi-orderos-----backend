import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextMrnNo,
  getMrnMeta,
  createMrn,
  getMrns,
  getMrnById,
  updateMrn,
  deleteMrn,
} from "../controllers/materialReturnNote.controller.js";

const router = express.Router();

router.get("/next-no", verifyJWT, getNextMrnNo);
router.get("/meta", verifyJWT, getMrnMeta);

router.post("/", verifyJWT, createMrn);
router.get("/", verifyJWT, getMrns);
router.get("/:id", verifyJWT, getMrnById);
router.put("/:id", verifyJWT, updateMrn);
router.delete("/:id", verifyJWT, deleteMrn);

export default router;
