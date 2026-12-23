const DB_ERROR_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

export function isDatabaseConnectionError(error) {
  if (!error) return false;
  if (error.name === "PrismaClientInitializationError") return true;
  if (typeof error.code === "string" && DB_ERROR_CODES.has(error.code)) {
    return true;
  }
  const msg = String(error.message || "").toLowerCase();
  return (
    msg.includes("can't reach database server") ||
    msg.includes("cant reach database server") ||
    msg.includes("connection terminated") ||
    msg.includes("connection timeout") ||
    msg.includes("server has closed the connection") ||
    msg.includes("econnrefused") ||
    msg.includes("etimedout") ||
    msg.includes("enotfound") ||
    msg.includes("eai_again") ||
    msg.includes("getaddrinfo") ||
    msg.includes("timed out fetching a new connection")
  );
}
