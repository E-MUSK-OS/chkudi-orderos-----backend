import prisma from "../config/prisma.js";

export const createOtp = async (data) => {
  return prisma.emailOtp.create({
    data,
  });
};

export const findOtp = async ({ email, otp, purpose }) => {
  const cleanEmail = String(email || "").trim();
  return prisma.emailOtp.findFirst({
    where: {
      email: { equals: cleanEmail, mode: "insensitive" },
      otp,
      purpose,
    },
  });
};

export const deleteOtp = async (id) => {
  return prisma.emailOtp.delete({
    where: {
      id,
    },
  });
};

export const deleteOldOtps = async ({ email, purpose }) => {
  const cleanEmail = String(email || "").trim();
  return prisma.emailOtp.deleteMany({
    where: {
      email: { equals: cleanEmail, mode: "insensitive" },
      purpose,
    },
  });
};

export const deleteExpiredOtps = async () => {
  return prisma.emailOtp.deleteMany({
    where: {
      expiresAt: {
        lt: new Date(),
      },
    },
  });
};

export const countRecentOtps = async ({ email, purpose, from }) => {
  const cleanEmail = String(email || "").trim();
  return prisma.emailOtp.count({
    where: {
      email: { equals: cleanEmail, mode: "insensitive" },
      purpose,
      createdAt: {
        gte: from,
      },
    },
  });
};
