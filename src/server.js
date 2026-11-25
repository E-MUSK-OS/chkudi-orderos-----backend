import "dotenv/config";

import { createServer } from "http";
import { Server } from "socket.io";

import app from "./app.js";
import "./crons/amazonAnalytics.cron.js";
import { initSocket } from "./socket/socket.js";
import { initAmazonQueue } from "./modules/amazon/jobs/amazonQueue.js";
import { startAmazonCrons } from "./modules/amazon/jobs/amazonCrons.js";

const PORT = process.env.PORT || 5000;

const httpServer = createServer(app);

const allowedOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://netuorderos.io",
  "https://www.netuorderos.io",
  "https://chkudi-orderos-frontend.vercel.app",
];

if (process.env.FRONTEND_URL && !allowedOrigins.includes(process.env.FRONTEND_URL)) {
  allowedOrigins.push(process.env.FRONTEND_URL);
}

const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (
        allowedOrigins.includes(origin) ||
        origin === "https://netuorderos.io" ||
        origin === "https://www.netuorderos.io" ||
        origin.endsWith(".netuorderos.io") ||
        /^http:\/\/localhost:\d+$/.test(origin) ||
        /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
        /^http:\/\/192\.168\.\d+\.\d+:\d+$/.test(origin)
      ) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
  },
});

initSocket(io);

initAmazonQueue().catch((err) => console.warn("Failed to init Amazon Queue:", err.message));
startAmazonCrons();

io.on("connection", (socket) => {
  console.log("🟢 Socket connected:", socket.id);

  const handshakeUserId = socket.handshake.auth?.userId || socket.handshake.query?.userId;
  if (handshakeUserId) {
    socket.join(`user:${handshakeUserId}`);
    console.log(`👤 User ${handshakeUserId} auto-joined room user:${handshakeUserId} via handshake`);
  }

  socket.on("join:user", (userId) => {
    if (!userId) return;

    socket.join(`user:${userId}`);
    console.log(`👤 User ${userId} joined room user:${userId}`);
  });

  socket.on("disconnect", (reason) => {
    console.log("🔴 Socket disconnected:", socket.id, reason);
  });
});

httpServer.timeout = 15 * 60 * 1000; // 15 minutes timeout for 1GB-2GB batch uploads
httpServer.keepAliveTimeout = 75000;
httpServer.headersTimeout = 76000;

httpServer.listen(PORT, () => {
  console.log("=================================");
  console.log(`🚀 Server running on Port ${PORT}`);
  console.log(`🌍 http://localhost:${PORT}`);
  console.log("=================================");
});

