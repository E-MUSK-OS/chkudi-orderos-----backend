import { Router } from "express";

import {
  getProfile,
  updateProfile,
} from "../controllers/profile.controller.js";

import { verifyJWT, requireFreshAuth } from "../middleware/auth.middleware.js";

const requireFreshAuthOnEmailChange = (req, res, next) => {
  if (req.body && typeof req.body.email === "string" && req.body.email.trim()) {
    return requireFreshAuth(req, res, next);
  }
  return next();
};

const router = Router();

router.get("/", verifyJWT, getProfile);

router.patch("/", verifyJWT, requireFreshAuthOnEmailChange, updateProfile);

export default router;
