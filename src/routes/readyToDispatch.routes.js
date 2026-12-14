import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  dispatchReadyItems,
  getReadyToDispatch,
} from "../controllers/readyToDispatch.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getReadyToDispatch);
router.post("/dispatch", dispatchReadyItems);

export default router;
