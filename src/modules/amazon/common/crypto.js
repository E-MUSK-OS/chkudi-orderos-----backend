import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96 bits recommended for GCM
const AUTH_TAG_LENGTH = 16;

// Preserve legacy SHA-256 derivation and ciphertext layout.
export function getEncryptionKey(secret = process.env.AMAZON_TOKEN_ENCRYPTION_KEY) {
  if (!secret || Buffer.byteLength(secret.trim()) < 32 || secret === process.env.JWT_ACCESS_SECRET) {
    throw new Error("Configure an independent AMAZON_TOKEN_ENCRYPTION_KEY (at least 32 bytes).");
  }
  return crypto.createHash("sha256").update(String(secret)).digest();
}

/**
 * Encrypts a plaintext string (e.g. LWA Refresh Token) using AES-256-GCM.
 * Output format: base64(iv + authTag + ciphertext)
 */
export function encryptToken(plainText, secret) {
  if (!plainText) return null;
  const key = getEncryptionKey(secret);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  
  let encrypted = cipher.update(plainText, "utf8");
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  const authTag = cipher.getAuthTag();

  const combined = Buffer.concat([iv, authTag, encrypted]);
  return combined.toString("base64");
}

/**
 * Decrypts an encrypted token previously encrypted with encryptToken.
 */
export function decryptToken(encryptedBase64, secret) {
  if (!encryptedBase64) return null;
  const key = getEncryptionKey(secret);
  const combined = Buffer.from(encryptedBase64, "base64");

  if (combined.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error("Invalid encrypted payload: buffer too short");
  }

  const iv = combined.subarray(0, IV_LENGTH);
  const authTag = combined.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = combined.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(ciphertext, undefined, "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
}

/**
 * Generates a signed OAuth state token to prevent CSRF and replay attacks.
 * Valid for 15 minutes.
 */
export function generateOAuthState({ userId, marketplaceAccountId = null, region = "EU" }) {
  const key = getEncryptionKey();
  const payload = {
    userId,
    marketplaceAccountId,
    region,
    nonce: crypto.randomBytes(16).toString("hex"),
    exp: Date.now() + 15 * 60 * 1000, // 15 minutes
  };

  const payloadString = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", key).update(payloadString).digest("base64url");

  return `${payloadString}.${signature}`;
}

/**
 * Validates and decodes an OAuth state token.
 * Throws an error if expired or signature is invalid.
 */
export function verifyOAuthState(stateToken) {
  if (!stateToken || typeof stateToken !== "string" || !stateToken.includes(".")) {
    throw new Error("Invalid OAuth state format");
  }

  const [payloadString, signature] = stateToken.split(".");
  const key = getEncryptionKey();
  const expectedSignature = crypto.createHmac("sha256", key).update(payloadString).digest("base64url");

  const sigBuffer = Buffer.from(signature);
  const expBuffer = Buffer.from(expectedSignature);

  if (sigBuffer.length !== expBuffer.length || !crypto.timingSafeEqual(sigBuffer, expBuffer)) {
    throw new Error("Invalid OAuth state signature. Potential CSRF attack.");
  }

  const payload = JSON.parse(Buffer.from(payloadString, "base64url").toString("utf8"));
  if (Date.now() > payload.exp) {
    throw new Error("OAuth state has expired. Please restart the authorization process.");
  }

  return payload;
}
