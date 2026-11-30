import jwt from "jsonwebtoken";

export const generateAccessToken = (payload, options = {}) => {
  return jwt.sign(payload, process.env.JWT_ACCESS_SECRET, {
    expiresIn: "7d",
    ...options,
  });
};

export const generateRefreshToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_REFRESH_SECRET, {
    expiresIn: "7d",
  });
};

export const verifyRefreshToken = (token) => {
  return jwt.verify(token, process.env.JWT_REFRESH_SECRET);
};

export const verifyAccessToken = (token) => {
  return jwt.verify(token, process.env.JWT_ACCESS_SECRET);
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
