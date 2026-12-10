import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  autoGenerateStitchingWorkerRemuneration,
  createStitchingWorkerRemuneration,
  deleteStitchingWorkerRemuneration,
  getCreateMeta,
  getLotBundleData,
  getStitchingWorkerRemunerationById,
  getStitchingWorkerRemunerations,
  getStitchingWorkerWorkSummary,
  updateStitchingWorkerRemuneration,
} from "../controllers/stitchingWorkerRemuneration.controller.js";

const router = Router();

router.get("/", verifyJWT, getStitchingWorkerRemunerations);
router.get("/create-meta", verifyJWT, getCreateMeta);
router.get("/lot-bundle-data", verifyJWT, getLotBundleData);
router.get("/work-summary", verifyJWT, getStitchingWorkerWorkSummary);
router.get("/:id", verifyJWT, getStitchingWorkerRemunerationById);
router.post("/auto-generate", verifyJWT, autoGenerateStitchingWorkerRemuneration);
router.post("/", verifyJWT, createStitchingWorkerRemuneration);
router.patch("/:id", verifyJWT, updateStitchingWorkerRemuneration);
router.delete("/:id", verifyJWT, deleteStitchingWorkerRemuneration);

export default router;
