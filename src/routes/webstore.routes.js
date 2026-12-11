import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getWebstores,
  getNextWebstoreCode,
  getWebstoreById,
  createWebstore,
  updateWebstore,
  toggleWebstoreStatus,
  deleteWebstore,
  testSpapiConnection,
  getMarketPlaceAllInfoList,
  getMarketPlaceAllInfoByName,
  upsertMarketPlaceAllInfo,
  getParentWebstores,
} from "../controllers/webstore.controller.js";

const router = Router();

router.get("/", verifyJWT, getWebstores);
router.get("/next-code", verifyJWT, getNextWebstoreCode);
router.get("/parent-webstores", verifyJWT, getParentWebstores);
router.get("/marketplace-info", verifyJWT, getMarketPlaceAllInfoList);
router.get("/marketplace-info/:name", verifyJWT, getMarketPlaceAllInfoByName);
router.put("/marketplace-info", verifyJWT, upsertMarketPlaceAllInfo);
router.post("/test-spapi", verifyJWT, testSpapiConnection);
router.get("/:id", verifyJWT, getWebstoreById);
router.post("/", verifyJWT, createWebstore);
router.put("/:id", verifyJWT, updateWebstore);
router.patch("/:id/status", verifyJWT, toggleWebstoreStatus);
router.delete("/:id", verifyJWT, deleteWebstore);

export default router;

