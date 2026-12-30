import { verifyAccessToken } from "../utils/jwt.js";
import { isAllowedOrigin } from "../middleware/csrf.middleware.js";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://netuorderos.io",
  "https://www.netuorderos.io",
];

/**
 * Shared Socket.IO origin validator for local dev and production subdomains.
 */
export const isSocketOriginAllowed = (origin, extraOrigins = []) => {
  if (!origin) return true;

  const list = [...DEFAULT_ALLOWED_ORIGINS, ...extraOrigins];
  if (process.env.FRONTEND_URL && !list.includes(process.env.FRONTEND_URL)) {
    list.push(process.env.FRONTEND_URL);
  }

  return Boolean(
    list.includes(origin) ||
      isAllowedOrigin(origin) ||
      origin.endsWith(".netuorderos.io") ||
      /^http:\/\/localhost:\d+$/.test(origin) ||
      /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
      /^http:\/\/192\.168\.\d+\.\d+:\d+$/.test(origin)
  );
};

/**
 * Extracts the accessToken from the Socket.IO handshake cookie header or auth payload.
 */
export const extractSocketAccessToken = (handshake) => {
  const rawCookie = handshake?.headers?.cookie || "";
  if (rawCookie) {
    const pairs = rawCookie.split(";");
    for (const pair of pairs) {
      const idx = pair.indexOf("=");
      if (idx === -1) continue;
      const name = pair.slice(0, idx).trim();
      if (name === "accessToken") {
        try {
          return decodeURIComponent(pair.slice(idx + 1).trim());
        } catch {
          return pair.slice(idx + 1).trim();
        }
      }
    }
  }

  const authToken = handshake?.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, "").trim();
  }

  return null;
};

/**
 * Socket.IO authentication middleware that verifies the HttpOnly accessToken cookie.
 */
export const socketAuthMiddleware = (socket, next) => {
  try {
    const token = extractSocketAccessToken(socket.handshake);
    if (!token) {
      return next(new Error("Unauthorized: access token missing"));
    }

    const decoded = verifyAccessToken(token);
    if (!decoded?.id) {
      return next(new Error("Unauthorized: invalid token payload"));
    }

    socket.data.userId = decoded.id;
    socket.data.isImpersonation = Boolean(decoded.isImpersonation);
    return next();
  } catch {
    return next(new Error("Unauthorized: invalid or expired token"));
  }
};

/**
 * Attaches authenticated room joining and disconnect handlers to a Socket.IO server.
 */
export const registerAuthenticatedSocketHandlers = (io, logPrefix = "👤") => {
  io.use(socketAuthMiddleware);
  const activeSupportSockets = new Map();

  io.on("connection", (socket) => {
    const authedUserId = socket.data.userId;
    const room = authedUserId ? `user:${authedUserId}` : null;
    console.log("🟢 Socket connected:", socket.id, "user:", authedUserId);

    if (authedUserId && room) {
      socket.join(room);
      console.log(`${logPrefix} User ${authedUserId} auto-joined room ${room}`);

      if (socket.data.isImpersonation) {
        let set = activeSupportSockets.get(authedUserId);
        if (!set) {
          set = new Set();
          activeSupportSockets.set(authedUserId, set);
        }
        set.add(socket.id);
        socket.to(room).emit("support:session_status", {
          active: true,
          supportName: "NetuOrderOS Support",
        });
      } else if (activeSupportSockets.get(authedUserId)?.size > 0) {
        socket.emit("support:session_status", {
          active: true,
          supportName: "NetuOrderOS Support",
        });
      }
    }

    socket.on("join:user", (requestedUserId) => {
      if (!authedUserId) return;
      // Only allow joining the authenticated user's own room
      if (requestedUserId && requestedUserId !== authedUserId) {
        return;
      }
      socket.join(room);
    });

    socket.on("support:request_status", () => {
      if (!authedUserId) return;
      const isActive = (activeSupportSockets.get(authedUserId)?.size || 0) > 0;
      socket.emit("support:session_status", {
        active: isActive,
        supportName: "NetuOrderOS Support",
      });
    });

    for (const evt of [
      "support:cursor",
      "support:navigate",
      "support:scroll",
      "support:input",
      "support:click",
    ]) {
      socket.on(evt, (payload) => {
        if (!authedUserId || !socket.data.isImpersonation) return;
        socket.to(`user:${authedUserId}`).emit(evt, payload);
      });
    }

    socket.on("disconnect", (reason) => {
      if (authedUserId && room && socket.data.isImpersonation) {
        const set = activeSupportSockets.get(authedUserId);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) {
            activeSupportSockets.delete(authedUserId);
            io.to(room).emit("support:cursor", { active: false });
            io.to(room).emit("support:session_status", { active: false });
          }
        } else {
          socket.to(room).emit("support:cursor", { active: false });
        }
      }
      console.log("🔴 Socket disconnected:", socket.id, reason);
    });
  });
};
