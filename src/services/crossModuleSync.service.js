import prisma from "../config/prisma.js";
import { getIO } from "../socket/socket.js";
import { getIstDate } from "../repositories/flipkartBatch.repository.js";
import { getActivityContext } from "../utils/activityContext.js";

/**
 * 1. Validate and Sync Flipkart AWB Scan -> VMS Tracking ID Scan
 * Called when an operator scans an AWB in Flipkart AWB Scan.
 * STRICT BUSINESS RULE:
 * If no VMS recording exists for this AWB ID and user, rejects with:
 * "No VMS found for this AWB ID."
 * If VMS recording exists, updates it to SCANNED and emits 'tracking:updated'.
 */
export const validateAndSyncFlipkartAwbToVms = async ({
  userId,
  awb,
  scanDeviceIp = null,
}) => {
  const cleanAwb = String(awb || "").trim();
  if (!cleanAwb || !userId) {
    return {
      success: false,
      message: "Invalid AWB tracking barcode.",
    };
  }

  try {
    // 1. Check if a real VMS recording exists for this AWB (exact match first)
    let vmsRecord = await prisma.vMSScan.findFirst({
      where: {
        userId,
        trackingId: { equals: cleanAwb, mode: "insensitive" },
      },
      orderBy: { createdAt: "desc" },
    });

    // Fallback: token matching for multi-tracking strings in VMS (e.g. "FMPP123 / FMPP456")
    if (!vmsRecord && cleanAwb.length >= 8) {
      const candidates = await prisma.vMSScan.findMany({
        where: {
          userId,
          trackingId: { contains: cleanAwb, mode: "insensitive" },
        },
        orderBy: { createdAt: "desc" },
      });
      vmsRecord = candidates.find((c) => {
        const tokens = (c.trackingId || "")
          .split(/[\r\n]+|\s+\/\s+|\s*,\s*|\s+/)
          .map((t) => t.trim().toLowerCase());
        return tokens.includes(cleanAwb.toLowerCase());
      }) || null;
    }

    // 2. If NO VMS recording exists, reject with explicit error
    if (!vmsRecord) {
      return {
        success: false,
        noVms: true,
        message: "No VMS found for this AWB ID.",
      };
    }

    // 3. If VMS record exists and is not yet SCANNED, update all matching VMS records for this tracking ID
    let updatedVms = vmsRecord;
    if (vmsRecord.packingScanStatus !== "SCANNED") {
      const istScanTime = getIstDate(new Date());
      const resolvedScanIp =
        scanDeviceIp ?? getActivityContext()?.ipAddress ?? null;
      await prisma.vMSScan.updateMany({
        where: {
          userId,
          trackingId: { equals: vmsRecord.trackingId, mode: "insensitive" },
        },
        data: {
          packingScanStatus: "SCANNED",
          packingScannedAt: istScanTime,
          ...(resolvedScanIp ? { scanDeviceIp: resolvedScanIp } : {}),
        },
      });
      updatedVms = {
        ...vmsRecord,
        packingScanStatus: "SCANNED",
        packingScannedAt: istScanTime,
        ...(resolvedScanIp ? { scanDeviceIp: resolvedScanIp } : {}),
      };
    }

    // 4. Emit VMS socket event to user room so any open VMS screen live-updates
    try {
      const io = getIO();
      const baseUrl = process.env.BACKEND_URL || "http://localhost:5000";
      const fullUpdatedScan = {
        ...vmsRecord,
        ...updatedVms,
        packingScanStatus: "SCANNED",
        videoUrl:
          vmsRecord.videoUrl ||
          (vmsRecord.filePath ? `${baseUrl}/api/v1/vms/media/${vmsRecord.id}/video` : null),
        thumbnailUrl:
          vmsRecord.thumbnailUrl ||
          (vmsRecord.thumbnailPath
            ? `${baseUrl}/api/v1/vms/media/${vmsRecord.id}/thumbnail`
            : null),
      };

      io.to(`user:${userId}`).emit("tracking:updated", {
        trackingId: updatedVms.trackingId,
        userId,
        scanId: updatedVms.id,
        packingScanStatus: "SCANNED",
        scan: fullUpdatedScan,
      });
      console.log(`📦 [CrossSync] VMS tracking:updated emitted for user:${userId} - ${cleanAwb}`);
    } catch (socketErr) {
      console.warn("⚠️ [CrossSync] VMS socket emission failed:", socketErr.message);
    }

    return { success: true, vmsRecord: updatedVms };
  } catch (error) {
    console.error("❌ [CrossSync] validateAndSyncFlipkartAwbToVms error:", error);
    return {
      success: false,
      message: "Failed to validate VMS recording.",
    };
  }
};

/**
 * 2. Sync VMS Tracking ID Scan -> Flipkart AWB Scan (Flipkart Accounts Only)
 * Called when a tracking ID is marked SCANNED in VMS Tracking ID Scan.
 * STRICT BUSINESS RULE:
 * Only executes if the scan belongs to a Flipkart account!
 * Other marketplaces (Amazon, Meesho, etc.) remain completely untouched.
 */
export const syncVmsToFlipkartAwb = async ({ userId, trackingId, accountName }) => {
  const cleanTrackingId = String(trackingId || "").trim();
  if (!cleanTrackingId || !userId) return;

  try {
    // 1. STRICT RULE: Check if account is explicitly provided and is a non-Flipkart account (e.g. Amazon, Meesho)
    if (accountName) {
      const isExplicitNonFlipkart = !/flipkart|flipkart/i.test(String(accountName));
      if (isExplicitNonFlipkart) {
        // Amazon, Meesho, and other non-Flipkart accounts remain completely untouched!
        return;
      }
    }

    // 2. Check if this tracking ID belongs to a Flipkart order for this user (exact match first)
    let flipkartOrder = await prisma.flipkartOrder.findFirst({
      where: {
        userId,
        awb: { equals: cleanTrackingId, mode: "insensitive" },
      },
      orderBy: { createdAt: "desc" },
    });

    // Fallback: token matching if multi-AWB string in database
    if (!flipkartOrder && cleanTrackingId.length >= 8) {
      const candidates = await prisma.flipkartOrder.findMany({
        where: {
          userId,
          awb: { contains: cleanTrackingId, mode: "insensitive" },
        },
        orderBy: { createdAt: "desc" },
      });
      flipkartOrder =
        candidates.find((c) => {
          const tokens = (c.awb || "")
            .split(/[\r\n]+|\s+\/\s+|\s*,\s*|\s+/)
            .map((t) => t.trim().toLowerCase());
          return tokens.includes(cleanTrackingId.toLowerCase());
        }) || null;
    }

    // If no matching Flipkart order found, do nothing
    if (!flipkartOrder) {
      return;
    }

    // 3. If already SCANNED in Flipkart AWB Scan, no-op
    if (flipkartOrder.packingScanStatus === "SCANNED") {
      return;
    }

    // 4. Update all matching Flipkart orders for this AWB to SCANNED
    const istNow = getIstDate(new Date());
    await prisma.flipkartOrder.updateMany({
      where: {
        userId,
        awb: { equals: flipkartOrder.awb, mode: "insensitive" },
      },
      data: {
        packingScanStatus: "SCANNED",
        updatedAt: istNow,
      },
    });

    const updated = {
      ...flipkartOrder,
      packingScanStatus: "SCANNED",
      updatedAt: istNow,
    };

    // 5. Emit Flipkart AWB Scan socket event to user room
    try {
      const io = getIO();
      const payload = {
        userId,
        id: updated.id,
        awb: updated.awb,
        orderId: updated.orderId,
        packingScanStatus: "SCANNED",
        order: updated,
      };
      io.to(`user:${userId}`).emit("flipkartOrderStatusUpdated", payload);
      io.to(`user:${userId}`).emit("flipkartOrderStatusUpdated", payload);
      console.log(
        `📡 [CrossSync] flipkartOrderStatusUpdated emitted for user:${userId} - AWB:${updated.awb}`
      );
    } catch (socketErr) {
      console.warn("⚠️ [CrossSync] Flipkart socket emission failed:", socketErr.message);
    }
  } catch (err) {
    console.warn("⚠️ [CrossSync] syncVmsToFlipkartAwb failed silently:", err.message);
  }
};
