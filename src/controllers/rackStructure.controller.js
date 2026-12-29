import * as XLSX from "xlsx";
import {
  bulkDeleteRackStructures,
  bulkImportRackStructures,
  createRackStructure,
  deleteRackStructure,
  getNextRackStructureCode,
  listRackStructures,
  updateRackStructure,
} from "../repositories/rackStructure.repository.js";

const getUserId = (req) => req.userId || req.user?.id;

export const getRackStructuresController = async (req, res, next) => {
  try {
    const { search = "", page = 1, limit = 10 } = req.query;
    const data = await listRackStructures(getUserId(req), {
      search: String(search),
      page: Number(page) || 1,
      limit: Number(limit) || 10,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getNextRackStructureCodeController = async (req, res, next) => {
  try {
    const code = await getNextRackStructureCode(getUserId(req));
    res.json({ success: true, data: { code } });
  } catch (err) {
    next(err);
  }
};

export const createRackStructureController = async (req, res, next) => {
  try {
    const rackAddress = String(req.body?.rackAddress || "").trim();
    if (!rackAddress) {
      return res.status(400).json({
        success: false,
        message: "Rack Address is required.",
      });
    }
    const created = await createRackStructure(getUserId(req), req.body);
    res.status(201).json({
      success: true,
      message: "Rack created successfully.",
      data: created,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ success: false, message: err.message });
    }
    next(err);
  }
};

export const updateRackStructureController = async (req, res, next) => {
  try {
    const rackAddress = String(req.body?.rackAddress || "").trim();
    if (!rackAddress) {
      return res.status(400).json({
        success: false,
        message: "Rack Address is required.",
      });
    }
    const updated = await updateRackStructure(
      getUserId(req),
      req.params.id,
      req.body
    );
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Rack not found.",
      });
    }
    res.json({
      success: true,
      message: "Rack updated successfully.",
      data: updated,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ success: false, message: err.message });
    }
    next(err);
  }
};

export const deleteRackStructureController = async (req, res, next) => {
  try {
    const deleted = await deleteRackStructure(getUserId(req), req.params.id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Rack not found.",
      });
    }
    res.json({
      success: true,
      message: "Rack deleted successfully.",
    });
  } catch (err) {
    next(err);
  }
};

export const bulkDeleteRackStructuresController = async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (!ids.length) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one rack to delete.",
      });
    }

    const result = await bulkDeleteRackStructures(getUserId(req), ids);
    res.json({
      success: true,
      message: `${result.deletedCount} rack(s) deleted successfully.`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

export const downloadBlankRackTemplateController = async (req, res, next) => {
  try {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([["Rack", "Capacity"]]);
    ws["!cols"] = [{ wch: 24 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, "Rack Structure");

    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="rack-structure-blank-template.xlsx"'
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
};

export const importRackStructuresExcelController = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        success: false,
        message: "Please upload an Excel file (.xlsx, .xls, or .csv).",
      });
    }

    const wb = XLSX.read(req.file.buffer, { type: "buffer" });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      return res.status(400).json({
        success: false,
        message: "The uploaded workbook contains no sheets.",
      });
    }

    const sheet = wb.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

    if (!rawRows.length) {
      return res.status(400).json({
        success: false,
        message: "No data rows found in the uploaded file.",
      });
    }

    const parsedRows = rawRows
      .map((row) => {
        const normalized = {};
        for (const [k, v] of Object.entries(row)) {
          normalized[String(k || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "")] = v;
        }
        const rackAddress = String(
          normalized.rack ??
            normalized.rackaddress ??
            normalized.rackname ??
            normalized.bin ??
            ""
        ).trim();
        const capacity = Number(
          normalized.capacity ?? normalized.rackcapacity ?? 0
        );
        return {
          rackAddress,
          capacity: Number.isFinite(capacity) ? capacity : 0,
        };
      })
      .filter((r) => r.rackAddress.length > 0);

    if (!parsedRows.length) {
      return res.status(400).json({
        success: false,
        message: 'Could not find valid rows with a "Rack" column.',
      });
    }

    const result = await bulkImportRackStructures(getUserId(req), parsedRows);
    res.json({
      success: true,
      message: `Imported ${result.totalProcessed} rack(s) (${result.createdCount} added, ${result.updatedCount} updated).`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};
