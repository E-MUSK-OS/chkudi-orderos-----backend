import { resolveWorkspaceSuperAdminId } from "../utils/workspace.js";
import {
  findStockAssessmentsService,
  findStockAssessmentPartiesService,
  findPartyMaterialsForAssessmentService,
  createStockAssessmentsService,
  updateStockAssessmentService,
  updateStockAssessmentStatusService,
  deleteStockAssessmentService,
} from "../services/stockAssessment.service.js";

const getWorkspaceId = (req) => resolveWorkspaceSuperAdminId(req.user) || req.user.id;

export const listStockAssessments = async (req, res, next) => {
  try {
    const data = await findStockAssessmentsService(getWorkspaceId(req), req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const listStockAssessmentParties = async (req, res, next) => {
  try {
    const data = await findStockAssessmentPartiesService(getWorkspaceId(req));
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const listPartyMaterialsForAssessment = async (req, res, next) => {
  try {
    const data = await findPartyMaterialsForAssessmentService(
      getWorkspaceId(req),
      req.query.partyName,
      req.query.partyId
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const createStockAssessments = async (req, res, next) => {
  try {
    const data = await createStockAssessmentsService(getWorkspaceId(req), req.body);
    return res.status(201).json({
      success: true,
      message: "Stock assessment saved successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateStockAssessment = async (req, res, next) => {
  try {
    const data = await updateStockAssessmentService(
      req.params.id,
      getWorkspaceId(req),
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Stock assessment updated successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateStockAssessmentStatus = async (req, res, next) => {
  try {
    const data = await updateStockAssessmentStatusService(
      req.params.id,
      getWorkspaceId(req),
      req.body.status,
      req.body.pin
    );
    return res.status(200).json({
      success: true,
      message: "Status updated successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteStockAssessment = async (req, res, next) => {
  try {
    await deleteStockAssessmentService(req.params.id, getWorkspaceId(req));
    return res.status(200).json({
      success: true,
      message: "Stock assessment deleted.",
    });
  } catch (error) {
    next(error);
  }
};
