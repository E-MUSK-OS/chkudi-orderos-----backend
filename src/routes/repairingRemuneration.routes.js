import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createRepairingRemuneration,
  deleteRepairingRemuneration,
  getRepairingRemunerations,
} from "../controllers/repairingRemuneration.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getRepairingRemunerations);
router.post("/", createRepairingRemuneration);
router.delete("/:id", deleteRepairingRemuneration);

export default router;
