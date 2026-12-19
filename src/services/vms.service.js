import { getIO } from "../socket/socket.js";
import { syncVmsToFlipkartAwb } from "./crossModuleSync.service.js";
import prisma from "../config/prisma.js";
import {
  createScan,
  getScanById,
  getScanByTrackingId,
  getScanByTrackingIdAndUser,
  updateScan,
  getAllScans,
  getScanCount,
  deleteScan,
  createUploadedScan,
  getUserVMS,
  updatePackingScanStatus,
  getPackingScanByTrackingId,
  getUserById,
  getAccountById,
  getOperatorById,
} from "../repositories/vms.repository.js";

export const createScanService = async (data) => {
  const scan = await createScan(data);
  const fullScan = await getScanById(scan.id);
  const baseUrl = process.env.BACKEND_URL || "http://localhost:5000";
  const mappedScan = {
    ...fullScan,
    videoUrl: fullScan?.videoUrl || (fullScan?.filePath ? `${baseUrl}/api/v1/vms/media/${fullScan.id}/video` : null),
    thumbnailUrl: fullScan?.thumbnailUrl || (fullScan?.thumbnailPath ? `${baseUrl}/api/v1/vms/media/${fullScan.id}/thumbnail` : null),
  };

  if (data.userId) {
    try {
      const io = getIO();
      io.to(`user:${data.userId}`).emit("vms:new", mappedScan);
      console.log(`📦 New VMS scan sent to user:${data.userId} - ${mappedScan.trackingId}`);
    } catch (error) {
      console.error("❌ New VMS socket event failed:", error);
    }
  }

  return mappedScan;
};

export const getScanByIdService = async (id) => {
  return await getScanById(id);
};

export const getScanByTrackingIdService = async (trackingId) => {
  return await getScanByTrackingId(trackingId);
};

export const updateScanService = async (id, data) => {
  return await updateScan(id, data);
};

export const deleteScanService = async (id, userId) => {
  const scan = await getScanById(id);
  if (!scan) {
    throw new Error("Scan not found.");
  }

  if (userId && scan.userId && scan.userId !== userId) {
    throw new Error("Unauthorized to delete this scan.");
  }

  // Delete files from NAS if they exist
  if (scan.filePath) {
    try { await fs.unlink(scan.filePath); } catch (e) { /* ignore if not found */ }
  }
  if (scan.thumbnailPath) {
    try { await fs.unlink(scan.thumbnailPath); } catch (e) { /* ignore if not found */ }
  }

  const deleted = await deleteScan(id);

  if (scan.userId) {
    try {
      const io = getIO();
      io.to(`user:${scan.userId}`).emit("vms:deleted", { id: scan.id, trackingId: scan.trackingId });
      console.log(`🗑️ Delete VMS scan sent to user:${scan.userId} - ${id}`);
    } catch (error) {
      console.error("❌ Delete VMS socket event failed:", error);
    }
  }

  return deleted;
};

export const getAllScansService = async ({ page = 1, limit = 20 }) => {
  const scans = await getAllScans({
    page,
    limit,
  });

  const total = await getScanCount();

  return {
    scans,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

import fs from "fs/promises";
import path from "path";
import { buildRecordingPath, buildThumbnailPath } from "../utils/nasPath.js";
import { generateVideoThumbnail, getVideoDuration } from "../utils/videoThumbnail.js";

export const uploadRecordingService = async ({
  trackingId,
  userId,
  file,
  operatorId,
  accountId,
  cameraName,
  videoMonitorIp = null,
}) => {
  if (!file) {
    throw new Error("Video file is required.");
  }

  if (!operatorId || operatorId === "null" || operatorId === "undefined") {
    throw new Error("Operator ID is required to upload recording.");
  }

  if (!accountId || accountId === "null" || accountId === "undefined") {
    throw new Error("Account ID is required to upload recording.");
  }

  // Always create a new scan record for each upload
  // This ensures we don't overwrite existing completed recordings

  // Check if there's an existing scan with this trackingId for this specific user/tenant
  const existing = await getScanByTrackingIdAndUser(trackingId, userId);

  if (existing) {
    // Delete files from NAS if they exist
    if (existing.filePath) {
      try { await fs.unlink(existing.filePath); } catch (e) { /* ignore if not found */ }
    }
    if (existing.thumbnailPath) {
      try { await fs.unlink(existing.thumbnailPath); } catch (e) { /* ignore if not found */ }
    }
    // Delete the old record from DB
    await deleteScan(existing.id);
  }

  // Helper to handle form-data strings like "null" or "undefined" or ""
  const sanitizeFk = (id) => (!id || id === "null" || id === "undefined" || id.trim() === "") ? null : id;

  const cleanOperatorId = sanitizeFk(operatorId);
  const cleanAccountId = sanitizeFk(accountId);

  // Create a new record for each upload attempt
  const scan = await createUploadedScan({
    trackingId,
    userId,
    status: "PENDING",
    operatorId: cleanOperatorId,
    accountId: cleanAccountId,
    cameraName: cameraName || null,
    videoMonitorIp: videoMonitorIp || null,
  });

  let videoPath;
  let thumbnailPath;
  try {
    const date = new Date();

    // Fetch user details to get the name instead of the ID
    const user = await getUserById(userId);
    const folderName = user && user.fullName ? user.fullName : userId;

    let accountName = "default";
    if (cleanAccountId) {
      const account = await getAccountById(cleanAccountId);
      if (account && account.accountName) {
        accountName = account.accountName;
      }
    }

    let operatorName = "default";
    if (cleanOperatorId) {
      const operator = await getOperatorById(cleanOperatorId);
      if (operator && operator.operatorName) {
        operatorName = operator.operatorName;
      }
    }

    const pad = (n) => n.toString().padStart(2, "0");
    const formattedDate = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const formattedTime = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
    const formattedDateTime = `${formattedDate}_${formattedTime}`;

    videoPath = buildRecordingPath(
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate(),
      folderName,
      accountName,
      operatorName,
      cameraName || "default",
      trackingId,
      formattedDateTime
    );

    thumbnailPath = buildThumbnailPath(
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate(),
      folderName,
      accountName,
      operatorName,
      cameraName || "default",
      trackingId,
      formattedDateTime
    );

    await fs.mkdir(path.dirname(videoPath), { recursive: true });
    await fs.writeFile(videoPath, file.buffer);

    await fs.mkdir(path.dirname(thumbnailPath), { recursive: true });
    const generatedThumbnail = await generateVideoThumbnail(videoPath, thumbnailPath);
    const duration = await getVideoDuration(videoPath);

    const videoUrl = `/vms/media/${scan.id}/video`;
    const thumbnailUrl = `/vms/media/${scan.id}/thumbnail`;

    // Update the scan with NAS details
    const updatedScan = await updateScan(scan.id, {
      status: "COMPLETED",
      filePath: videoPath,
      thumbnailPath: generatedThumbnail,
      duration: duration ?? null,
      videoUrl: videoUrl,
      thumbnailUrl: thumbnailUrl,
      fileName: file.originalname,
      fileSize: file.size,
      uploadedAt: new Date(),
      operatorId: cleanOperatorId,
      accountId: cleanAccountId,
      cameraName: cameraName || null,
    });

    const fullScan = await getScanById(scan.id);
    const baseUrl = process.env.BACKEND_URL || "http://localhost:5000";
    const mappedScan = {
      ...fullScan,
      videoUrl: fullScan?.videoUrl || (fullScan?.filePath ? `${baseUrl}/api/v1/vms/media/${fullScan.id}/video` : null),
      thumbnailUrl: fullScan?.thumbnailUrl || (fullScan?.thumbnailPath ? `${baseUrl}/api/v1/vms/media/${fullScan.id}/thumbnail` : null),
    };

    if (userId) {
      try {
        const io = getIO();
        io.to(`user:${userId}`).emit("vms:new", mappedScan);
        console.log(`📦 New VMS recording sent to user:${userId} - ${trackingId}`);
      } catch (error) {
        console.error("❌ New VMS recording socket event failed:", error);
      }
    }

    return mappedScan;
  } catch (error) {
    // Update status to FAILED
    await updateScan(scan.id, {
      status: "FAILED",
    });

    if (videoPath) {
      try { await fs.unlink(videoPath); } catch (e) { /* best effort */ }
    }
    if (thumbnailPath) {
      try { await fs.unlink(thumbnailPath); } catch (e) { /* best effort */ }
    }

    throw error;
  }
};

// export const saveRecordingService = async ({
//   trackingId,
//   userId,
//   videoUrl,
//   thumbnailUrl,
//   duration,
//   bytes,
//   publicId,
//   version,
//   operatorId,
//   accountId,
//   cameraName,
// }) => {
//   const existingScan = await getScanByTrackingId(trackingId);

//   if (existingScan && existingScan.status === "COMPLETED") {
//     const newScan = await createUploadedScan({
//       trackingId,
//       userId,
//       status: "COMPLETED",
//       videoUrl,
//       thumbnailUrl,
//       duration: duration ? Math.round(duration) : null,
//       fileSize: bytes,
//       publicId,
//       version,
//       uploadedAt: new Date(),
//       operatorId: operatorId || null,
//       accountId: accountId || null,
//       cameraName: cameraName || null,
//     });
//     return newScan;
//   }
//   if (existingScan && existingScan.status !== "COMPLETED") {
//     if (existingScan.publicId) {
//       try {
//         await deleteVideoFromCloudinary(existingScan.publicId);
//       } catch (error) {
//         console.error("Failed to delete old video:", error);
//       }
//     }

//     const updatedScan = await updateScan(existingScan.id, {
//       userId,
//       status: "COMPLETED",
//       videoUrl,
//       thumbnailUrl,
//       duration: duration ? Math.round(duration) : null,
//       fileSize: bytes,
//       publicId,
//       version,
//       uploadedAt: new Date(),
//       operatorId: operatorId || null,
//       accountId: accountId || null,
//       cameraName: cameraName || null,
//     });
//     return updatedScan;
//   }

//   const newScan = await createUploadedScan({
//     trackingId,
//     userId,
//     status: "COMPLETED",
//     videoUrl,
//     thumbnailUrl,
//     duration: duration ? Math.round(duration) : null,
//     fileSize: bytes,
//     publicId,
//     version,
//     uploadedAt: new Date(),
//     operatorId: operatorId || null,
//     accountId: accountId || null,
//     cameraName: cameraName || null,
//   });
//   return newScan;
// };

// Deleted saveRecordingService

export const getUserVMSService = async (userId) => {
  return await getUserVMS(userId);
};

export const updatePackingScanStatusService = async ({
  trackingId,
  userId,
  scanDeviceIp = null,
}) => {

  let resolvedTrackingId = trackingId.trim();

  // ── Block Flipkart Order ID format (e.g. OD...) and SKU scans ──────────────
  const isFlipkartOrderId = /^OD\d+/i.test(resolvedTrackingId);
  if (isFlipkartOrderId) {
    return {
      success: false,
      message: "Order ID scan is blocked. Only FSN and AWB Tracking ID scans are allowed for Flipkart.",
    };
  }

  try {
    // Check if the scanned value matches any FlipkartOrder.orderId
    const orderIdMatch = await prisma.flipkartOrder.findFirst({
      where: {
        userId,
        orderId: { equals: resolvedTrackingId, mode: "insensitive" },
      },
      select: { id: true, orderId: true },
    });
    if (orderIdMatch) {
      return {
        success: false,
        message: "Order ID scan is blocked. Only FSN and AWB Tracking ID scans are allowed for Flipkart.",
      };
    }

    // Check if the scanned value is a Flipkart SKU (and NOT an AWB or FSN)
    const skuMatch = await prisma.flipkartOrder.findFirst({
      where: {
        userId,
        sku: { equals: resolvedTrackingId, mode: "insensitive" },
        NOT: [
          { awb: { equals: resolvedTrackingId, mode: "insensitive" } },
          { fsn: { equals: resolvedTrackingId, mode: "insensitive" } },
        ],
      },
      select: { id: true, sku: true },
    });

    if (skuMatch) {
      // Check if this code happens to be an FSN / ASIN
      const isAsinOrFsn = await prisma.asinImport.findFirst({
        where: {
          userId,
          asin: { equals: resolvedTrackingId, mode: "insensitive" },
        },
        select: { id: true },
      });

      if (!isAsinOrFsn) {
        return {
          success: false,
          message: "SKU scan is blocked. Only FSN and AWB Tracking ID scans are allowed for Flipkart.",
        };
      }
    }
  } catch (err) {
    console.warn("⚠️ [VMS] Flipkart ID check warning:", err.message);
  }

  // ── FSN → AWB resolution ──────────────────────────────────────────────────
  // If the scanned code is NOT found as a VMS trackingId, try it as a Flipkart FSN.
  // If found, resolve to the associated AWB and use that for the scan instead.
  let directScan = await getPackingScanByTrackingId({
    trackingId: resolvedTrackingId,
    userId,
  });

  if (!directScan) {
    // Try to find a FlipkartOrder where fsn matches the scanned code
    try {
      const flipkartOrderByFsn = await prisma.flipkartOrder.findFirst({
        where: {
          userId,
          fsn: { equals: resolvedTrackingId, mode: "insensitive" },
          awb: { not: { in: ["N/A", "-", ""] } },
        },
        orderBy: { updatedAt: "desc" },
        select: { awb: true, fsn: true },
      });

      if (flipkartOrderByFsn && flipkartOrderByFsn.awb) {
        const resolvedAwb = flipkartOrderByFsn.awb.trim();
        if (resolvedAwb && resolvedAwb.toUpperCase() !== "N/A" && resolvedAwb !== "-") {
          console.log(`🔍 [VMS] FSN "${resolvedTrackingId}" resolved to AWB "${resolvedAwb}" for user:${userId}`);
          resolvedTrackingId = resolvedAwb;
          // Re-check VMS with the resolved AWB
          directScan = await getPackingScanByTrackingId({
            trackingId: resolvedTrackingId,
            userId,
          });
        }
      } else {
        // Also check AsinImport where asin represents FSN
        const asinImportMatch = await prisma.asinImport.findFirst({
          where: {
            userId,
            asin: { equals: resolvedTrackingId, mode: "insensitive" },
          },
          select: { sku: true, asin: true },
        });

        if (asinImportMatch && asinImportMatch.sku) {
          const orderBySku = await prisma.flipkartOrder.findFirst({
            where: {
              userId,
              sku: { equals: asinImportMatch.sku, mode: "insensitive" },
              awb: { not: { in: ["N/A", "-", ""] } },
            },
            orderBy: { updatedAt: "desc" },
            select: { awb: true },
          });

          if (orderBySku && orderBySku.awb) {
            const resolvedAwb = orderBySku.awb.trim();
            if (resolvedAwb && resolvedAwb.toUpperCase() !== "N/A" && resolvedAwb !== "-") {
              console.log(`🔍 [VMS] FSN(ASIN) "${resolvedTrackingId}" resolved to AWB "${resolvedAwb}" for user:${userId}`);
              resolvedTrackingId = resolvedAwb;
              directScan = await getPackingScanByTrackingId({
                trackingId: resolvedTrackingId,
                userId,
              });
            }
          }
        }
      }
    } catch (fsnErr) {
      console.warn("⚠️ [VMS] FSN→AWB resolution failed:", fsnErr.message);
    }
  }

  const scan = directScan;

  if (!scan) {
    return {
      success: false,
      message: "Tracking ID not found.",
    };
  }

  if (scan.packingScanStatus === "SCANNED") {
    return {
      success: false,
      message: "Tracking ID already scanned.",
    };
  }

  const updatedScan = await updatePackingScanStatus({
    id: scan.id,
    scanDeviceIp,
  });

  const baseUrl = process.env.BACKEND_URL || "http://localhost:5000";
  const fullUpdatedScan = {
    ...scan,
    ...updatedScan,
    packingScanStatus: updatedScan.packingScanStatus,
    videoUrl: scan.videoUrl || (scan.filePath ? `${baseUrl}/api/v1/vms/media/${scan.id}/video` : null),
    thumbnailUrl: scan.thumbnailUrl || (scan.thumbnailPath ? `${baseUrl}/api/v1/vms/media/${scan.id}/thumbnail` : null),
  };

  try {
    const io = getIO();

    io.to(`user:${userId}`).emit("tracking:updated", {
      trackingId: resolvedTrackingId,
      userId,
      scanId: updatedScan.id,
      packingScanStatus: updatedScan.packingScanStatus,
      scan: fullUpdatedScan,
    });

    console.log(`📦 Tracking update sent to user:${userId} - ${resolvedTrackingId}${resolvedTrackingId !== trackingId.trim() ? ` (resolved from FSN: ${trackingId})` : ""}`);
  } catch (error) {
    console.error("❌ Tracking socket event failed:", error);
  }

  // Cross-Module Sync: If this scan belongs to a Flipkart account/order, update FlipkartOrders to SCANNED
  // Other marketplaces (Amazon, Meesho, etc.) remain completely untouched as they are
  try {
    syncVmsToFlipkartAwb({
      userId,
      trackingId: resolvedTrackingId,
      accountName: scan.account?.accountName,
    });
  } catch (syncErr) {
    console.warn("⚠️ Cross-sync to Flipkart Order failed:", syncErr.message);
  }

  return {
    success: true,
    message: resolvedTrackingId !== trackingId.trim()
      ? `FSN resolved to AWB "${resolvedTrackingId}" and scanned successfully.`
      : "Tracking scanned successfully.",
    resolvedTrackingId,
    data: fullUpdatedScan,
  };
};


// export const updatePackingScanStatusService = async ({
//   trackingId,
//   userId,
// }) => {
//   // 1. Tracking ID શોધો
//   const scan = await getPackingScanByTrackingId({
//     trackingId,
//     userId,
//   });

//   if (!scan) {
//     return {
//       success: false,
//       message: "Tracking ID not found.",
//     };
//   }

//   // 2. Already scanned check
//   if (scan.packingScanStatus === "SCANNED") {
//     return {
//       success: false,
//       message: "Tracking ID already scanned.",
//     };
//   }

//   // 3. Database update
//   const updatedScan = await updatePackingScanStatus({
//     id: scan.id,
//   });

//   // =====================================
//   // 4. SOCKET EVENT
//   // =====================================

//   const io = getIO();

//   io.to(`user:${userId}`).emit("tracking:updated", {
//     trackingId: updatedScan.trackingId,
//     userId: updatedScan.userId,
//     scanId: updatedScan.id,
//     packingScanStatus: updatedScan.packingScanStatus,
//   });

//   console.log("📦 Tracking update emitted:", {
//     trackingId: updatedScan.trackingId,
//     userId: updatedScan.userId,
//     scanId: updatedScan.id,
//     packingScanStatus: updatedScan.packingScanStatus,
//   });

//   return {
//     success: true,
//     message: "Tracking scanned successfully.",
//   };
// };