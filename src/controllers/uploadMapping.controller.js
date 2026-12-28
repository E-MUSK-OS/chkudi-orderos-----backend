import {
  getUploadMappingStoresService,
  getUploadMappingsService,
  getBlankTemplateBufferService,
  getExistingListingsBufferService,
  uploadNewMappingsService,
  uploadSalesRateService,
  createUploadMappingService,
  updateUploadMappingService,
  deleteUploadMappingService,
} from "../services/uploadMapping.service.js";

export const getUploadMappingStores = async (req, res, next) => {
  try {
    const data = await getUploadMappingStoresService(req.user.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getUploadMappings = async (req, res, next) => {
  try {
    const data = await getUploadMappingsService(req.user.id, req.query);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const downloadBlankTemplate = async (req, res, next) => {
  try {
    const { buffer, filename } = await getBlankTemplateBufferService(
      req.user.id,
      req.query.webstoreId
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.status(200).send(buffer);
  } catch (err) {
    next(err);
  }
};

export const downloadExistingListings = async (req, res, next) => {
  try {
    const { buffer, filename } = await getExistingListingsBufferService(
      req.user.id,
      req.query.webstoreId
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.status(200).send(buffer);
  } catch (err) {
    next(err);
  }
};

export const uploadNewMappings = async (req, res, next) => {
  try {
    const data = await uploadNewMappingsService(
      req.user.id,
      req.body?.webstoreId || req.query?.webstoreId,
      req.file?.buffer
    );
    return res.status(200).json({
      success: true,
      message: `Processed ${data.processed} mapping(s) successfully.`,
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const uploadSalesRate = async (req, res, next) => {
  try {
    const data = await uploadSalesRateService(
      req.user.id,
      req.body?.webstoreId || req.query?.webstoreId,
      req.file?.buffer
    );
    return res.status(200).json({
      success: true,
      message: `Updated ${data.updated} listing(s) successfully.`,
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const createUploadMapping = async (req, res, next) => {
  try {
    const data = await createUploadMappingService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Mapping saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateUploadMapping = async (req, res, next) => {
  try {
    const data = await updateUploadMappingService(req.user.id, req.params.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Mapping updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteUploadMapping = async (req, res, next) => {
  try {
    await deleteUploadMappingService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Mapping deleted.",
    });
  } catch (err) {
    next(err);
  }
};
