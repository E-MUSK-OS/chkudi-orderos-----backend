import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createInHouseJobWorkLayerReturn,
  deleteInHouseJobWorkLayerReturn,
  getInHouseJobWorkLayerReturns,
  updateInHouseJobWorkLayerReturn,
} from "../controllers/inHouseJobWorkLayerReturn.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getInHouseJobWorkLayerReturns);
router.post("/", createInHouseJobWorkLayerReturn);
router.put("/:id", updateInHouseJobWorkLayerReturn);
router.delete("/:id", deleteInHouseJobWorkLayerReturn);

export default router;
