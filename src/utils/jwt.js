import crypto from "crypto";
import jwt from "jsonwebtoken";

const deriveEncryptionKey = (secret) => {
  const baseSecret = process.env.JWT_PAYLOAD_ENCRYPTION_KEY || secret;
  return crypto.createHash("sha256").update(String(baseSecret)).digest();
};

const encryptPayload = (payload, secret) => {
  const key = deriveEncryptionKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const json = JSON.stringify(payload ?? {});
  const encrypted = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
};

const decryptPayload = (decoded, secret) => {
  if (!decoded || typeof decoded !== "object" || typeof decoded.d !== "string") {
    return decoded;
  }
  const parts = decoded.d.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token payload");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveEncryptionKey(secret);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]).toString("utf8");

  const parsed = JSON.parse(decrypted);
  return {
    ...parsed,
    ...(decoded.iat !== undefined ? { iat: decoded.iat } : {}),
    ...(decoded.exp !== undefined ? { exp: decoded.exp } : {}),
  };
};

export const generateAccessToken = (payload, options = {}) => {
  const secret = process.env.JWT_ACCESS_SECRET;
  const encrypted = encryptPayload(payload, secret);
  return jwt.sign({ d: encrypted }, secret, {
    expiresIn: "7d",
    ...options,
  });
};

export const generateRefreshToken = (payload) => {
  const secret = process.env.JWT_REFRESH_SECRET;
  const encrypted = encryptPayload(payload, secret);
  return jwt.sign({ d: encrypted }, secret, {
    expiresIn: "7d",
  });
};

export const verifyRefreshToken = (token) => {
  const secret = process.env.JWT_REFRESH_SECRET;
  const decoded = jwt.verify(token, secret);
  return decryptPayload(decoded, secret);
};

export const verifyAccessToken = (token) => {
  const secret = process.env.JWT_ACCESS_SECRET;
  const decoded = jwt.verify(token, secret);
  return decryptPayload(decoded, secret);
};

export const generatePasswordResetToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_RESET_PASSWORD_SECRET, {
    expiresIn: "10m",
  });
};

export const verifyPasswordResetToken = (token) => {
  return jwt.verify(token, process.env.JWT_RESET_PASSWORD_SECRET);
};

const getLoginOtpChallengeSecret = () =>
  `${process.env.JWT_ACCESS_SECRET}:login-otp-challenge`;

export const generateLoginOtpChallengeToken = (payload) => {
  return jwt.sign(
    { ...payload, purpose: "LOGIN_OTP_CHALLENGE" },
    getLoginOtpChallengeSecret(),
    { expiresIn: "10m" }
  );
};

export const verifyLoginOtpChallengeToken = (token) => {
  const payload = jwt.verify(token, getLoginOtpChallengeSecret());
  if (payload?.purpose !== "LOGIN_OTP_CHALLENGE") {
    throw new Error("Invalid login OTP challenge token");
  }
  return payload;
};
