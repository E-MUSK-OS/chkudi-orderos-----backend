import prisma from "../config/prisma.js";
import {
  isValidProductAnalyticsUrl,
  parseAndValidateProductAnalyticsExcel,
} from "../utils/profileExcelImports.js";

export const getAmazonAnalytics = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { day, operator } = req.query;

    const where = { userId };
    if (day && day !== "all") {
      where.day = { equals: day, mode: "insensitive" };
    }
    if (operator && operator !== "all") {
      where.operatorName = { equals: operator, mode: "insensitive" };
    }

    const data = await prisma.amazonAnalytics.findMany({
      where,
      include: { history: true },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({
      status: "success",
      results: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const uploadAmazonAnalytics = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { data, updateOnly } = req.body;
    const isUpdateOnly = updateOnly === true || updateOnly === "true";

    if (!data || !Array.isArray(data) || data.length === 0) {
      return res.status(400).json({
        status: "fail",
        message: "The uploaded file contains no data rows. Please provide at least one valid record with a Seller SKU.",
      });
    }

    const VALID_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const validationErrors = [];

    // Deduplicate case-insensitively by Seller SKU and validate records
    const deduplicatedMap = new Map();

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const rowNum = i + 2;

      if (!item || typeof item !== "object") {
        validationErrors.push(`Row ${rowNum}: Invalid row data.`);
        continue;
      }

      const rawSku = item.sku !== undefined && item.sku !== null ? String(item.sku).trim() : "";
      if (!rawSku) {
        validationErrors.push(`Row ${rowNum}: Missing 'Seller SKU'. Seller SKU is required for every row.`);
        continue;
      }
      if (rawSku.length > 255) {
        validationErrors.push(`Row ${rowNum} (${rawSku.slice(0, 30)}...): Seller SKU must be at most 255 characters.`);
        continue;
      }

      let normalizedDay = undefined;
      if (item.day !== undefined && item.day !== null && String(item.day).trim() !== "") {
        const rawDay = String(item.day).trim();
        const matchedDay = VALID_DAYS.find((d) => d.toLowerCase() === rawDay.toLowerCase());
        if (!matchedDay) {
          validationErrors.push(
            `Row ${rowNum} (${rawSku}): Invalid Day '${rawDay}'. Allowed days are: Sunday, Monday, Tuesday, Wednesday, Thursday, Friday, Saturday.`
          );
        } else {
          normalizedDay = matchedDay;
        }
      }

      let normalizedUrl = undefined;
      if (item.url !== undefined && item.url !== null && String(item.url).trim() !== "") {
        let rawUrl = String(item.url).trim();
        if (/^www\./i.test(rawUrl)) {
          rawUrl = `https://${rawUrl}`;
        }
        if (!isValidProductAnalyticsUrl(rawUrl)) {
          validationErrors.push(
            `Row ${rowNum} (${rawSku}): Invalid Product URL '${rawUrl}'. Must be a valid web link (e.g. https://www.amazon.in/dp/B0...).`
          );
        } else {
          normalizedUrl = rawUrl;
        }
      }

      let operatorName = undefined;
      if (item.operatorName !== undefined && item.operatorName !== null) {
        const trimmedOp = String(item.operatorName).trim();
        if (trimmedOp.length > 255) {
          validationErrors.push(
            `Row ${rowNum} (${rawSku}): Operator Name must be at most 255 characters.`
          );
        } else if (trimmedOp) {
          operatorName = trimmedOp;
        }
      }

      const skuKey = rawSku.toLowerCase();
      const existing = deduplicatedMap.get(skuKey) || {};
      deduplicatedMap.set(skuKey, {
        ...existing,
        sku: existing.sku || rawSku,
        ...(normalizedUrl ? { url: normalizedUrl } : {}),
        ...(operatorName !== undefined ? { operatorName } : {}),
        ...(normalizedDay !== undefined ? { day: normalizedDay } : {}),
      });
    }

    if (validationErrors.length > 0) {
      const displayMessage =
        validationErrors.length <= 3
          ? validationErrors.join("\n• ")
          : `${validationErrors.slice(0, 3).join("\n• ")}\n• ...and ${validationErrors.length - 3} more errors.`;

      return res.status(400).json({
        status: "fail",
        message: `Validation failed:\n• ${displayMessage}`,
        errors: validationErrors,
      });
    }

    const processedItems = Array.from(deduplicatedMap.values());
    if (processedItems.length === 0) {
      return res.status(400).json({
        status: "fail",
        message: "No valid records with a Seller SKU were found in the uploaded file.",
      });
    }

    // Match existing records case-insensitively so updates never create case-duplicate SKUs
    const existingRecords = await prisma.amazonAnalytics.findMany({
      where: { userId },
      select: { id: true, sku: true },
    });
    const existingByLowerSku = new Map(
      existingRecords.map((r) => [String(r.sku).toLowerCase(), r])
    );

    if (isUpdateOnly) {
      const missingRecords = processedItems.filter(
        (i) => !existingByLowerSku.has(i.sku.toLowerCase())
      );
      if (missingRecords.length > 0) {
        const missingSkus = missingRecords.map((i) => i.sku);
        const skuListStr =
          missingSkus.slice(0, 3).join(", ") +
          (missingSkus.length > 3 ? ` (+${missingSkus.length - 3} more)` : "");
        return res.status(400).json({
          status: "fail",
          message: `Seller SKU(s) [${skuListStr}] do not exist in your database. Update mode can only modify existing records.`,
        });
      }
    } else {
      const itemsWithoutUrl = processedItems.filter((item) => !item.url);
      const missingNewRecords = itemsWithoutUrl.filter(
        (i) => !existingByLowerSku.has(i.sku.toLowerCase())
      );
      if (missingNewRecords.length > 0) {
        const missingSkus = missingNewRecords.map((i) => i.sku);
        const skuListStr =
          missingSkus.slice(0, 3).join(", ") +
          (missingSkus.length > 3 ? ` (+${missingSkus.length - 3} more)` : "");
        return res.status(400).json({
          status: "fail",
          message: `Seller SKU(s) [${skuListStr}] do not exist in your database. A Product URL is required to create new tracking records.`,
        });
      }
    }

    const txOps = processedItems.map((item) => {
      const matched = existingByLowerSku.get(item.sku.toLowerCase());
      const updateData = {
        ...(item.url ? { url: item.url } : {}),
        ...(item.operatorName !== undefined ? { operatorName: item.operatorName } : {}),
        ...(item.day !== undefined ? { day: item.day } : {}),
      };

      if (matched) {
        return prisma.amazonAnalytics.update({
          where: { id: matched.id },
          data: updateData,
        });
      }

      return prisma.amazonAnalytics.upsert({
        where: {
          userId_sku: {
            userId,
            sku: item.sku,
          },
        },
        update: updateData,
        create: {
          userId,
          sku: item.sku,
          url: item.url || "",
          operatorName: item.operatorName || null,
          day: item.day || null,
        },
      });
    });

    await prisma.$transaction(txOps);

    res.status(200).json({
      status: "success",
      message: `Successfully processed ${processedItems.length} Product Analytics record(s).`,
      processedCount: processedItems.length,
    });
  } catch (error) {
    next(error);
  }
};

export const getSettings = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const setting = await prisma.amazonAnalyticsSetting.findUnique({
      where: { userId },
    });

    res.status(200).json({
      status: "success",
      data: setting,
    });
  } catch (error) {
    next(error);
  }
};

export const upsertSettings = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { time } = req.body;

    if (!time) {
      return res.status(400).json({
        status: "fail",
        message: "Time is required",
      });
    }

    const setting = await prisma.amazonAnalyticsSetting.upsert({
      where: { userId },
      update: { time },
      create: { userId, time },
    });

    res.status(200).json({
      status: "success",
      message: "Settings updated successfully",
      data: setting,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteBulkAmazonAnalytics = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        status: "fail",
        message: "No record IDs provided for deletion",
      });
    }

    const deleteResult = await prisma.amazonAnalytics.deleteMany({
      where: {
        id: { in: ids },
        userId,
      },
    });

    res.status(200).json({
      status: "success",
      message: `${deleteResult.count} record(s) deleted successfully`,
      count: deleteResult.count,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteAmazonAnalytics = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const existing = await prisma.amazonAnalytics.findFirst({
      where: {
        id,
        userId,
      },
    });

    if (!existing) {
      return res.status(404).json({
        status: "fail",
        message: "Record not found or unauthorized",
      });
    }

    await prisma.amazonAnalytics.delete({
      where: {
        id,
      },
    });

    res.status(200).json({
      status: "success",
      message: "Amazon Analytics record deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const importAmazonAnalyticsFromExcel = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: "No Excel file uploaded.",
      });
    }
    const validRows = parseAndValidateProductAnalyticsExcel(req.file.buffer);
    req.body = { data: validRows };
    return await uploadAmazonAnalytics(req, res, next);
  } catch (error) {
    if (error?.statusCode && error.statusCode < 500) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    next(error);
  }
};

