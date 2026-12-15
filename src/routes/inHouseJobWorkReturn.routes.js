import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  createInHouseJobWorkReturn,
  deleteInHouseJobWorkReturn,
  getInHouseJobWorkReturns,
  updateInHouseJobWorkReturn,
} from "../controllers/inHouseJobWorkReturn.controller.js";

const router = Router();

router.use(verifyJWT);

router.get("/", getInHouseJobWorkReturns);
router.post("/", createInHouseJobWorkReturn);
router.put("/:id", updateInHouseJobWorkReturn);
router.delete("/:id", deleteInHouseJobWorkReturn);

export default router;
