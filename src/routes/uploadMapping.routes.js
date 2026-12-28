import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import excelUpload from "../middleware/excelUpload.middleware.js";
import {
  getUploadMappingStores,
  getUploadMappings,
  downloadBlankTemplate,
  downloadExistingListings,
  uploadNewMappings,
  uploadSalesRate,
  createUploadMapping,
  updateUploadMapping,
  deleteUploadMapping,
} from "../controllers/uploadMapping.controller.js";

const router = Router();

router.get("/stores", verifyJWT, getUploadMappingStores);
router.get("/", verifyJWT, getUploadMappings);
router.get("/template/blank", verifyJWT, downloadBlankTemplate);
router.get("/template/existing", verifyJWT, downloadExistingListings);
router.post("/upload-new", verifyJWT, excelUpload.single("file"), uploadNewMappings);
router.post("/upload-rate", verifyJWT, excelUpload.single("file"), uploadSalesRate);
router.post("/", verifyJWT, createUploadMapping);
router.put("/:id", verifyJWT, updateUploadMapping);
router.delete("/:id", verifyJWT, deleteUploadMapping);

export default router;
