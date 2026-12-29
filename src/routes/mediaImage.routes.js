import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import { uploadMediaImage, uploadCompanyMedia } from "../controllers/mediaImage.controller.js";
import uploadImage from "../middleware/uploadImage.middleware.js";

const router = Router();

router.use(verifyJWT);

router.post("/upload-image", uploadImage.single("file"), uploadMediaImage);
router.post("/upload-company-media", uploadImage.single("file"), uploadCompanyMedia);

export default router;
