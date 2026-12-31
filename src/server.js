import { startOrderPoller } from "./modules/snapdeal/poller.js";
import "dotenv/config";

import { createServer } from "http";
import { Server } from "socket.io";

import app from "./app.js";
import "./crons/amazonAnalytics.cron.js";
import { initSocket } from "./socket/socket.js";
import {
  isSocketOriginAllowed,
  registerAuthenticatedSocketHandlers,
} from "./socket/socketAuth.js";
import { initAmazonQueue } from "./modules/amazon/jobs/amazonQueue.js";
import { startAmazonCrons } from "./modules/amazon/jobs/amazonCrons.js";

const PORT = process.env.PORT || 5000;

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (isSocketOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  },
});

initSocket(io);

initAmazonQueue().catch((err) => console.warn("Failed to init Amazon Queue:", err.message));
startAmazonCrons();
startOrderPoller();

registerAuthenticatedSocketHandlers(io, "👤");

httpServer.timeout = 15 * 60 * 1000; // 15 minutes timeout for 1GB-2GB batch uploads
httpServer.keepAliveTimeout = 75000;
httpServer.headersTimeout = 76000;

httpServer.listen(PORT, () => {
  console.log("=================================");
  console.log(`🚀 Server running on Port ${PORT}`);
  console.log(`🌍 http://localhost:${PORT}`);
  console.log("=================================");
});

