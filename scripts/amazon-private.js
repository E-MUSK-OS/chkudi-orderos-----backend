import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { run, targetErrors } from "./amazon-private-service.js";

dotenv.config({ quiet: true });
const db = new PrismaClient({ log: [] });

async function hiddenInput(label = "Amazon refresh token") {
  const input = process.stdin;
  if (!input.isTTY || !process.stderr.isTTY) throw new Error();
  const wasRaw = input.isRaw;
  input.setRawMode(true);
  try {
    process.stderr.write(label + " (hidden): ");
    let secret = "";
    for await (const bytes of input.iterator({ destroyOnReturn: false })) {
      for (const byte of bytes) {
        if (byte === 13 || byte === 10) return secret;
        if (byte === 8 || byte === 127) secret = secret.slice(0, -1);
        else if (byte >= 33 && byte <= 126 && secret.length < 8192) secret += String.fromCharCode(byte);
        else throw new Error();
      }
    }
    throw new Error();
  } finally {
    input.pause();
    input.setRawMode(wasRaw);
    process.stderr.write("\n");
  }
}

const [mode, userId, accountId, sellerId] = process.argv.slice(2);
try {
  if (process.env.DEBUG || process.env.NODE_DEBUG || process.execArgv.some(arg => arg.startsWith("--inspect"))) {
    console.error("Disable debug tracing before handling credentials.");
    process.exitCode = 1;
  } else if ((["audit", "rotate-key", "check", "import-existing", "test-existing"].includes(mode) && process.argv.length === 3) ||
      (["test", "import"].includes(mode) && process.argv.length === 6 && (mode !== "test" || accountId !== "new"))) {
    await run(db, mode, { userId, accountId, sellerId }, hiddenInput, console.log);
  } else {
    console.error("Use check, audit, rotate-key, import-existing, test-existing, import USER_ID ACCOUNT_ID_OR_new SELLER_ID, or test USER_ID ACCOUNT_ID SELLER_ID.");
    process.exitCode = 1;
  }
} catch (error) {
  const status = error.response?.status ?? error.status;
  const safeMessages = [
    ...Object.values(targetErrors),
    "No matching existing seller account.", "No active connection.",
    "Connection already exists. Use test-existing or review before reauthorization.",
    "Check requires exactly one approved user:seller pair.",
    "Check user ID, activation, verification and lock status.",
    "AMAZON marketplace missing or inactive.",
    "Amazon private seller binding denied.",
    "Ambiguous or ineligible Amazon account.",
    "Audit failed.", "Invalid configuration.", "Invalid refresh token.",
    "India participation unavailable.", "Participation unavailable.", "Listings unavailable.",
  ];
  console.error(safeMessages.includes(error.message) ? error.message : "Amazon operation failed. Check configuration, audit, target, TTY and permissions.",
    Number.isInteger(status) ? "HTTP " + status : "");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
