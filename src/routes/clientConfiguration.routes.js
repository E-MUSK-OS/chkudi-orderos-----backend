import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getClientConfig,
  getClientConfiguration,
  updateClientConfig,
  updateClientConfiguration,
} from "../controllers/clientConfiguration.controller.js";

// Optional JWT middleware: authenticates user if Bearer token or HttpOnly cookie is provided
const optionalJWT = (req, res, next) => {
  const hasBearer =
    req.headers.authorization && req.headers.authorization.startsWith("Bearer ");
  const hasCookie = Boolean(req.cookies?.accessToken);
  if (hasBearer || hasCookie) {
    return verifyJWT(req, res, next);
  }
  return next();
};

const router = Router();

router.get("/", optionalJWT, getClientConfig);
router.put("/", optionalJWT, updateClientConfig);
router.post("/", optionalJWT, updateClientConfig);
router.patch("/", optionalJWT, updateClientConfig);

export default router;
