import { notifications as snapdealNotifications } from "./modules/snapdeal/orderNotifications.js";
import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";

import routes from "./routes/index.routes.js";
import snapdeal from "./modules/snapdeal/routes.js";
import myntraOutboundRoutes from "./routes/myntraOutbound.routes.js";
import { errorHandler } from "./middleware/error.middleware.js";
import { activityLoggerMiddleware } from "./middleware/activityLogger.middleware.js";
import { mountSwagger } from "./config/swagger.js";
import "./crons/sheetDraft.cron.js";
import "./crons/amazonOrder.cron.js";
import "./crons/flipkartOrder.cron.js";
import "./crons/rememberMeCleanup.cron.js";
import "./crons/userHistoryCleanup.cron.js";
import { isAllowedOrigin } from "./middleware/csrf.middleware.js";

const app = express();

// Trust reverse proxy headers (X-Forwarded-Proto, X-Forwarded-For) for Secure cookie & IP detection
app.set("trust proxy", Number.parseInt(process.env.TRUST_PROXY || "1", 10) || 1);

const allowedOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://netuorderos.io",
  "https://www.netuorderos.io",
];

if (process.env.FRONTEND_URL && !allowedOrigins.includes(process.env.FRONTEND_URL)) {
  allowedOrigins.push(process.env.FRONTEND_URL);
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin) || isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  }),
);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    hsts:
      process.env.NODE_ENV === "production"
        ? { maxAge: 31536000, includeSubDomains: true }
        : false,
  }),
);
app.use(compression());
app.use(cookieParser());
app.use("/api/v1/snapdeal/notifications", snapdealNotifications);

app.use(express.json({ limit: "500mb" }));
app.use(express.urlencoded({ extended: true, limit: "500mb" }));

import fs from "fs";
import path from "path";
import { getAmazonBatchRootDir } from "./utils/amazonBatchNasPath.js";
import { getFlipkartBatchRootDir } from "./utils/flipkartBatchNasPath.js";
import { getCompanyMediaRootDir } from "./utils/companyMediaNasPath.js";
import { getUserProfileImageRootDir } from "./utils/userProfileNasPath.js";

const serveDynamicCompanyMedia = (req, res, next) => {
  const roots = [
    getCompanyMediaRootDir(),
    path.resolve(process.cwd(), "public", "uploads", "company-media"),
  ];
  const relPath = decodeURIComponent(req.path || "").replace(/^\/+/, "");
  if (!relPath || relPath.includes("..")) return next();

  for (const root of new Set(roots)) {
    const candidate = path.resolve(root, relPath);
    if (candidate.startsWith(path.resolve(root)) && fs.existsSync(candidate)) {
      try {
        if (fs.statSync(candidate).isFile()) {
          return res.sendFile(candidate);
        }
      } catch {
        // try next root
      }
    }
  }
  return next();
};

// Serve Amazon batches directly from configured NAS storage
app.use("/uploads/amazon-batches", express.static(getAmazonBatchRootDir()));
app.use("/uploads/flipkart-batches", express.static(getFlipkartBatchRootDir()));
app.use("/uploads/company-media", serveDynamicCompanyMedia);
app.use("/mnt/qnap-vms/company-media", serveDynamicCompanyMedia);

// Serve User profile images directly from configured NAS storage
app.use("/uploads/user-profile-image", express.static(getUserProfileImageRootDir()));
app.use("/mnt/qnap-vms/user-profile-image", express.static(getUserProfileImageRootDir()));

// Serve public static folder
app.use(express.static(path.join(process.cwd(), "public")));

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Chkudi OrderOS Backend Running",
  });
});

mountSwagger(app, routes, [myntraOutboundRoutes]);

// Snapdeal redirects include a credential. Keep the entire flow outside activity capture.
app.use("/api/v1/marketplace-accounts/snapdeal", snapdeal);
app.use("/api/v1", activityLoggerMiddleware, routes);
app.use("/", myntraOutboundRoutes);
app.use(errorHandler);

export default app;
