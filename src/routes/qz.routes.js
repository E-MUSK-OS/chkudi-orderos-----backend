import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Router } from "express";

const router = Router();

function resolvePemFromEnvOrFile(envValue, relativeFilePath) {
  if (envValue && String(envValue).trim()) {
    return String(envValue).replace(/\\n/g, "\n").trim();
  }
  const fullPath = path.join(process.cwd(), relativeFilePath);
  if (fs.existsSync(fullPath)) {
    return fs.readFileSync(fullPath, "utf8").trim();
  }
  return "";
}

/**
 * GET /api/v1/qz/certificate
 * Returns the public X.509 certificate for QZ Tray silent-print verification.
 * Returns empty string if no certificate is configured (graceful unsigned fallback).
 */
router.get("/certificate", (req, res) => {
  try {
    const cert = resolvePemFromEnvOrFile(
      process.env.QZ_CERTIFICATE,
      "certs/qz-digital-certificate.txt"
    );
    res.type("text/plain").status(200).send(cert);
  } catch (err) {
    console.warn("QZ certificate read error:", err);
    res.type("text/plain").status(200).send("");
  }
});

/**
 * POST /api/v1/qz/sign (and GET /api/v1/qz/sign)
 * Signs QZ Tray challenge strings using SHA512 + RSA private key.
 * Returns empty string if no private key is configured (graceful unsigned fallback).
 */
function handleSign(req, res) {
  try {
    const toSign = req.body?.request || req.body?.toSign || req.query?.request || "";
    const privateKey = resolvePemFromEnvOrFile(
      process.env.QZ_PRIVATE_KEY,
      "certs/qz-private-key.pem"
    );

    if (!toSign || !privateKey) {
      return res.type("text/plain").status(200).send("");
    }

    const signer = crypto.createSign("SHA512");
    signer.update(String(toSign));
    signer.end();
    const signature = signer.sign(privateKey, "base64");
    return res.type("text/plain").status(200).send(signature);
  } catch (err) {
    console.warn("QZ sign error:", err);
    return res.type("text/plain").status(200).send("");
  }
}

router.post("/sign", handleSign);
router.get("/sign", handleSign);

export default router;
