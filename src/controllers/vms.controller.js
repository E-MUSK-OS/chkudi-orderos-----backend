import {
  uploadVMSSchema,
  getUserVMSchema,
  updatePackingScanSchema,
} from "../validations/vms.validation.js";

import {
  createScanService,
  getScanByIdService,
  getScanByTrackingIdService,
  getAllScansService,
  updateScanService,
  deleteScanService,
  uploadRecordingService,
  getUserVMSService,
  updatePackingScanStatusService,
} from "../services/vms.service.js";
import { getClientIp } from "../utils/security.js";

export const createScan = async (req, res, next) => {
  try {
    const body = uploadVMSSchema.parse(req.body);
    const videoMonitorIp = getClientIp(req) || null;

    const scan = await createScanService({
      ...body,
      videoMonitorIp,
    });

    return res.status(201).json({
      success: true,
      message: "Scan created successfully.",
      data: scan,
    });
  } catch (error) {
    next(error);
  }
};

export const uploadRecording = async (req, res, next) => {
  // console.log("UPLOAD HIT");

  // console.log(req.body);

  // console.log(req.file);
  try {
    const body = uploadVMSSchema.parse(req.body);
    const effectiveUserId = req.userId || req.user?.id || body.userId;
    const videoMonitorIp = getClientIp(req) || null;

    const result = await uploadRecordingService({
      trackingId: body.trackingId,
      userId: effectiveUserId,
      file: req.file,
      operatorId: body.operatorId,
      accountId: body.accountId,
      cameraName: body.cameraName,
      videoMonitorIp,
      recordedAt: body.recordedAt,
    });

    return res.status(200).json({
      success: true,
      message: "Recording uploaded successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getScanById = async (req, res, next) => {
  try {
    const { id } = req.params;

    const scan = await getScanByIdService(id);

    return res.status(200).json({
      success: true,
      data: scan,
    });
  } catch (error) {
    next(error);
  }
};

export const getScanByTrackingId = async (req, res, next) => {
  try {
    const { trackingId } = req.params;

    const scan = await getScanByTrackingIdService(trackingId);

    return res.status(200).json({
      success: true,
      data: scan,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllScans = async (req, res, next) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    const result = await getAllScansService({
      page,
      limit,
    });

    const baseUrl = process.env.BACKEND_URL || "http://localhost:5000";
    const mappedScans = result.map(scan => ({
      ...scan,
      videoUrl: scan.videoUrl || (scan.filePath ? `${baseUrl}/api/v1/vms/media/${scan.id}/video` : null),
      thumbnailUrl: scan.thumbnailUrl || (scan.thumbnailPath ? `${baseUrl}/api/v1/vms/media/${scan.id}/thumbnail` : null),
    }));

    return res.status(200).json({
      success: true,
      data: mappedScans,
    });
  } catch (error) {
    next(error);
  }
};

export const updateScan = async (req, res, next) => {
  try {
    const { id } = req.params;

    const scan = await updateScanService(id, req.body);

    return res.status(200).json({
      success: true,
      message: "Scan updated successfully.",
      data: scan,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteScan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.userId || req.user?.id;

    await deleteScanService(id, userId);

    return res.status(200).json({
      success: true,
      message: "Scan deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// Deleted getUploadSignature

// Deleted saveRecording

export const getUserVMS = async (req, res, next) => {
  try {
    const body = getUserVMSchema.parse(req.body);
    const effectiveUserId = req.userId || req.user?.id || body.userId;

    const scans = await getUserVMSService(effectiveUserId);
    
    const baseUrl = process.env.BACKEND_URL || "http://localhost:5000";
    const mappedScans = scans.map(scan => ({
      ...scan,
      videoUrl: scan.videoUrl || (scan.filePath ? `${baseUrl}/api/v1/vms/media/${scan.id}/video` : null),
      thumbnailUrl: scan.thumbnailUrl || (scan.thumbnailPath ? `${baseUrl}/api/v1/vms/media/${scan.id}/thumbnail` : null),
    }));

    return res.status(200).json({
      success: true,
      message: "User VMS fetched successfully.",
      total: mappedScans.length,
      data: mappedScans,
    });
  } catch (error) {
    next(error);
  }
};

export const updatePackingScanStatus = async (req, res, next) => {
  try {
    const body = updatePackingScanSchema.parse(req.body);
    const effectiveUserId = req.userId || req.user?.id || body.userId;
    const scanDeviceIp = getClientIp(req) || null;

    const result = await updatePackingScanStatusService({
      trackingId: body.trackingId,
      userId: effectiveUserId,
      scanDeviceIp,
    });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
