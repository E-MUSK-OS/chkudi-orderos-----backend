import express from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  createParty,
  getAllParties,
  getPartyById,
  updateParty,
  deleteParty,
  bulkImportParties,
  importPartiesFromExcel,
} from "../controllers/party.controller.js";

const router = express.Router();

router.post("/bulk", verifyJWT, bulkImportParties);
router.post("/import-excel", verifyJWT, excelUpload.single("file"), importPartiesFromExcel);
router.post("/", verifyJWT, createParty);
router.get("/", verifyJWT, getAllParties);
router.get("/:id", verifyJWT, getPartyById);
router.put("/:id", verifyJWT, updateParty);
router.delete("/:id", verifyJWT, deleteParty);

export default router;
