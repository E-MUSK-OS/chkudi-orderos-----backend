import * as XLSX from "xlsx";
import {
  createCourierPartner,
  deleteCourierPartner,
  getCourierPartnerById,
  getNextCourierPartnerCode,
  listCourierPartners,
  listCourierTrackingNumbers,
  updateCourierPartner,
  uploadCourierTrackingNumbers,
} from "../repositories/courierPartner.repository.js";

function parseTrackingNumbersFromBuffer(buffer, originalname = "") {
  const lower = String(originalname).toLowerCase();
  if (lower.endsWith(".txt") || lower.endsWith(".csv")) {
    const text = buffer.toString("utf8");
    return text
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s && !/^tracking[\s_-]*(no|number|id)?$/i.test(s));
  }

  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];

  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
    header: 1,
    defval: "",
    raw: false,
  });

  const numbers = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const cell = String(row[0] ?? "").trim();
    if (!cell) continue;
    if (i === 0 && /^(tracking[\s_-]*(no|number|id)?|awb|awb[\s_-]*no)$/i.test(cell)) {
      continue;
    }
    numbers.push(cell);
  }
  return numbers;
}

export const getCourierPartners = async (req, res, next) => {
  try {
    const { search = "", page = 1, limit = 20 } = req.query;
    const data = await listCourierPartners(req.userId, {
      search: String(search),
      page: Number(page) || 1,
      limit: Number(limit) || 20,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getNextCode = async (req, res, next) => {
  try {
    const nextCode = await getNextCourierPartnerCode(req.userId);
    res.json({ success: true, data: { code: nextCode } });
  } catch (err) {
    next(err);
  }
};

export const getCourierPartner = async (req, res, next) => {
  try {
    const item = await getCourierPartnerById(req.userId, req.params.id);
    if (!item) {
      return res.status(404).json({ success: false, message: "Courier partner not found." });
    }
    res.json({ success: true, data: item });
  } catch (err) {
    next(err);
  }
};

export const createCourierPartnerController = async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Courier Partner Name is required.",
      });
    }

    const created = await createCourierPartner(req.userId, req.body);
    res.status(201).json({
      success: true,
      message: "Courier partner created successfully.",
      data: created,
    });
  } catch (err) {
    next(err);
  }
};

export const updateCourierPartnerController = async (req, res, next) => {
  try {
    if (req.body?.name !== undefined && !String(req.body.name).trim()) {
      return res.status(400).json({
        success: false,
        message: "Courier Partner Name cannot be empty.",
      });
    }

    const updated = await updateCourierPartner(req.userId, req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ success: false, message: "Courier partner not found." });
    }
    res.json({
      success: true,
      message: "Courier partner updated successfully.",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteCourierPartnerController = async (req, res, next) => {
  try {
    const deleted = await deleteCourierPartner(req.userId, req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Courier partner not found." });
    }
    res.json({
      success: true,
      message: "Courier partner deleted successfully.",
    });
  } catch (err) {
    next(err);
  }
};

export const uploadTrackingNumbersController = async (req, res, next) => {
  try {
    let numbers = [];

    if (req.file?.buffer) {
      numbers = parseTrackingNumbersFromBuffer(req.file.buffer, req.file.originalname);
    } else if (Array.isArray(req.body?.trackingNumbers)) {
      numbers = req.body.trackingNumbers;
    } else if (typeof req.body?.trackingNumbers === "string") {
      numbers = req.body.trackingNumbers.split(/[\r\n,;]+/);
    }

    if (!numbers.length) {
      return res.status(400).json({
        success: false,
        message: "No valid tracking numbers found to upload.",
      });
    }

    const result = await uploadCourierTrackingNumbers(
      req.userId,
      req.params.id,
      numbers
    );
    if (!result) {
      return res.status(404).json({ success: false, message: "Courier partner not found." });
    }

    res.json({
      success: true,
      message: `Uploaded ${result.insertedCount} tracking number(s)${
        result.skippedCount > 0 ? ` (${result.skippedCount} duplicate(s) skipped)` : ""
      }.`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const getTrackingNumbersController = async (req, res, next) => {
  try {
    const { status = "all", page = 1, limit = 50 } = req.query;
    const result = await listCourierTrackingNumbers(req.userId, req.params.id, {
      status: String(status),
      page: Number(page) || 1,
      limit: Number(limit) || 50,
    });
    if (!result) {
      return res.status(404).json({ success: false, message: "Courier partner not found." });
    }
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};
