import fs from "fs";
import path from "path";
import axios from "axios";
import prisma from "../../../config/prisma.js";
import { getAmazonBatchRootDir } from "../../../utils/amazonBatchNasPath.js";
import { amazonLogger } from "../common/logger.js";
import { getSpApiScheduledPackage } from "./spApiEasyShip.service.js";

/**
 * Service to manage Amazon shipping labels, invoices, and NAS file storage.
 * Stores document metadata in PostgreSQL and files in NAS storage.
 */

/**
 * Downloads and saves a shipping document buffer to NAS storage.
 */
export async function saveShippingDocToNas({ userId, orderNumber, fileBuffer, fileType = "pdf" }) {
  const rootDir = getAmazonBatchRootDir();
  const safeUserDir = path.join(rootDir, "shipping-docs", String(userId).replace(/[^a-zA-Z0-9_-]/g, ""));

  if (!fs.existsSync(safeUserDir)) {
    fs.mkdirSync(safeUserDir, { recursive: true });
  }

  const safeOrderNumber = String(orderNumber).replace(/[^a-zA-Z0-9_-]/g, "");
  const fileName = `shipping-label-${safeOrderNumber}.${fileType}`;
  const filePath = path.join(safeUserDir, fileName);

  await fs.promises.writeFile(filePath, fileBuffer);

  const servedUrl = `/uploads/amazon-batches/shipping-docs/${String(userId).replace(/[^a-zA-Z0-9_-]/g, "")}/${fileName}`;

  return {
    filePath,
    fileUrl: servedUrl,
    fileName,
  };
}

/**
 * Retrieves shipping label / tracking for an Amazon order and updates DB records.
 */
export async function getOrderShippingDetails({ marketplaceAccountId, userId, orderNumber }) {
  const account = await prisma.marketplaceAccount.findFirst({
    where: { id: marketplaceAccountId, userId },
    include: { connection: true },
  });

  if (!account) {
    throw new Error("Marketplace account not found.");
  }

  const marketplaceId = account.connection?.defaultMarketplaceId || "A21TJRUUN4KGV";

  try {
    const pkg = await getSpApiScheduledPackage({
      marketplaceAccountId,
      amazonOrderId: orderNumber,
      marketplaceId,
    });

    const trackingId = pkg.package?.trackingId || pkg.trackingId;

    if (trackingId) {
      // Update Order tracking in OrderOS
      await prisma.order.updateMany({
        where: { userId, marketplaceAccountId, orderNumber },
        data: {
          trackingId,
          courierName: "Amazon Easy Ship",
        },
      });
    }

    return pkg;
  } catch (error) {
    amazonLogger.warn(`Could not retrieve Easy Ship package for order ${orderNumber}`, { error: error.message });
    throw error;
  }
}
