import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import {
  isSocketOriginAllowed,
  registerAuthenticatedSocketHandlers,
} from "./socket/socketAuth.js";

const app = express();
// Default to 5001 to avoid conflicting with the main REST API if run locally
const PORT = process.env.WS_PORT || 5001;
const INTERNAL_SECRET = process.env.INTERNAL_WS_SECRET || "default_internal_ws_secret_123";

app.use(
  cors({
    origin: (origin, callback) => {
      if (isSocketOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);
app.use(express.json());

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

registerAuthenticatedSocketHandlers(io, "👥");

// Internal REST endpoint to bridge emits from the Vercel REST API
app.post("/internal/emit", (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader !== `Bearer ${INTERNAL_SECRET}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const { room, event, data } = req.body;
  
  if (!event) {
    return res.status(400).json({ error: "Event name is required" });
  }

  if (room) {
    io.to(room).emit(event, data);
  } else {
    io.emit(event, data);
  }

  res.status(200).json({ success: true });
});

httpServer.listen(PORT, () => {
  console.log("=================================");
  console.log(`🚀 Standalone WebSocket Server running on Port ${PORT}`);
  console.log("=================================");
});
