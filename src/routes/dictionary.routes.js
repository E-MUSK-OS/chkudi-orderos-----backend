import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getDictionaryData,
  createDictionaryEntry,
  deleteDictionaryEntry,
} from "../controllers/dictionary.controller.js";

const router = Router();

router.get("/", verifyJWT, getDictionaryData);
router.post("/", verifyJWT, createDictionaryEntry);
router.delete("/:id", verifyJWT, deleteDictionaryEntry);

export default router;
