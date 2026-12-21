import prisma from "../config/prisma.js";

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/**
 * Convert any date to literal IST (UTC+05:30) representation
 * so PostgreSQL TIMESTAMP(3) stores the actual Indian Standard Time.
 */
export const getIstDate = (date = new Date()) =>
  new Date(date.getTime() + IST_OFFSET_MS);

export const createScan = async (data) => {
  return await prisma.vMSScan.create({
    data,
  });
};

export const getScanById = async (id) => {
  return await prisma.vMSScan.findUnique({
    where: {
      id,
    },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          phone: true,
          role: true,
          isVerified: true,
          isActive: true,
        },
      },
      operator: {
        select: {
          id: true,
          operatorName: true,
          employeeCode: true,
          isActive: true,
          isLoggedIn: true,
          sessionId: true,
          lastSeen: true,
        },
      },
      account: {
        select: {
          id: true,
          accountName: true,
        },
      },
    },
  });
};

export const getUserById = async (id) => {
  return await prisma.user.findUnique({
    where: {
      id,
    },
    select: {
      fullName: true,
      username: true,
    }
  });
};

export const getAccountById = async (id) => {
  return await prisma.account.findUnique({
    where: {
      id,
    },
    select: {
      accountName: true,
    }
  });
};

export const getOperatorById = async (id) => {
  return await prisma.operator.findUnique({
    where: {
      id,
    },
    select: {
      operatorName: true,
    }
  });
};

export const getScanByTrackingId = async (trackingId) => {
  return await prisma.vMSScan.findFirst({
    where: {
      trackingId,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const getScanByTrackingIdAndUser = async (trackingId, userId) => {
  const where = { trackingId };
  if (userId) {
    where.userId = userId;
  }
  return await prisma.vMSScan.findFirst({
    where,
    orderBy: {
      createdAt: "desc",
    },
  });
};

export const updateScan = async (id, data) => {
  return await prisma.vMSScan.update({
    where: {
      id,
    },
    data,
  });
};

export const deleteScan = async (id) => {
  return await prisma.vMSScan.delete({
    where: {
      id,
    },
  });
};

export const getAllScans = async ({ page = 1, limit = 20 }) => {
  return await prisma.vMSScan.findMany({
    skip: (page - 1) * limit,

    take: limit,

    orderBy: {
      createdAt: "desc",
    },

    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          phone: true,
          role: true,
          isVerified: true,
          isActive: true,
        },
      },

      operator: {
        select: {
          id: true,
          operatorName: true,
          employeeCode: true,
          isActive: true,
          isLoggedIn: true,
          sessionId: true,
          lastSeen: true,
        },
      },

      account: {
        select: {
          id: true,
          accountName: true,
        },
      },
    },
  });
};

export const getScanCount = async () => {
  return await prisma.vMSScan.count();
};

export const createUploadedScan = async (data) => {
  return await prisma.vMSScan.create({
    data,
  });
};

export const getUserVMS = async (userId) => {
  return await prisma.vMSScan.findMany({
    where: {
      userId,
    },

    orderBy: {
      createdAt: "desc",
    },

    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          phone: true,
          role: true,
          isVerified: true,
          isActive: true,
        },
      },

      operator: {
        select: {
          id: true,
          operatorName: true,
          employeeCode: true,
          isActive: true,
          isLoggedIn: true,
          sessionId: true,
          lastSeen: true,
        },
      },

      account: {
        select: {
          id: true,
          accountName: true,
        },
      },
    },
  });
};

export const updatePackingScanStatus = async ({
  id,
  packingScannedAt,
  scanDeviceIp,
}) => {
  return await prisma.vMSScan.update({
    where: {
      id,
    },
    data: {
      packingScanStatus: "SCANNED",
      packingScannedAt: packingScannedAt ?? getIstDate(),
      ...(scanDeviceIp !== undefined ? { scanDeviceIp } : {}),
    },
  });
};

export const getPackingScanByTrackingId = async ({ trackingId, userId }) => {
  const cleanTrackingId = String(trackingId || "").trim();
  const include = {
    operator: {
      select: {
        id: true,
        operatorName: true,
      },
    },
    account: {
      select: {
        id: true,
        accountName: true,
      },
    },
  };

  const exactMatch = await prisma.vMSScan.findFirst({
    where: {
      trackingId: cleanTrackingId,
      userId,
    },
    orderBy: {
      createdAt: "desc",
    },
    include,
  });

  if (exactMatch || !cleanTrackingId) {
    return exactMatch;
  }

  // Fallback: match records whose DB trackingId has leading/trailing whitespace
  const candidates = await prisma.vMSScan.findMany({
    where: {
      userId,
      trackingId: {
        contains: cleanTrackingId,
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    include,
  });

  return candidates.find((c) => String(c.trackingId || "").trim() === cleanTrackingId) || null;
};
