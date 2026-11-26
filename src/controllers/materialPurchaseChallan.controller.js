import {
  getNextMaterialPurchaseChallanNoService,
  createMaterialPurchaseChallanService,
  findMaterialPurchaseChallansService,
  findMaterialPurchaseChallanByIdService,
  findSupplierPendingMaterialOrdersService,
  findSupplierPartySkusService,
  updateMaterialPurchaseChallanService,
  deleteMaterialPurchaseChallanService,
  exportMaterialPurchaseChallansToExcel,
} from "../services/materialPurchaseChallan.service.js";

export const getNextMaterialPurchaseChallanNo = async (req, res, next) => {
  try {
    const nextChallanNo = await getNextMaterialPurchaseChallanNoService(req.user.id);
    return res.status(200).json({
      success: true,
      data: { nextChallanNo },
    });
  } catch (error) {
    next(error);
  }
};

export const createMaterialPurchaseChallan = async (req, res, next) => {
  try {
    const challan = await createMaterialPurchaseChallanService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Material Purchase Challan created successfully.",
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseChallans = async (req, res, next) => {
  try {
    const result = await findMaterialPurchaseChallansService(req.user.id, req.query);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getMaterialPurchaseChallanById = async (req, res, next) => {
  try {
    const challan = await findMaterialPurchaseChallanByIdService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const getSupplierPendingMaterialOrders = async (req, res, next) => {
  try {
    const orders = await findSupplierPendingMaterialOrdersService(
      req.user.id,
      req.params.supplierId
    );
    return res.status(200).json({
      success: true,
      data: orders,
    });
  } catch (error) {
    next(error);
  }
};

export const getSupplierPartySkus = async (req, res, next) => {
  try {
    const partySkus = await findSupplierPartySkusService(
      req.user.id,
      req.params.supplierId
    );
    return res.status(200).json({
      success: true,
      data: partySkus,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMaterialPurchaseChallan = async (req, res, next) => {
  try {
    const challan = await updateMaterialPurchaseChallanService(
      req.params.id,
      req.user.id,
      req.body
    );
    return res.status(200).json({
      success: true,
      message: "Material Purchase Challan updated successfully.",
      data: challan,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMaterialPurchaseChallan = async (req, res, next) => {
  try {
    await deleteMaterialPurchaseChallanService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Material Purchase Challan deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const exportMaterialPurchaseChallansExcel = async (req, res, next) => {
  try {
    const buffer = await exportMaterialPurchaseChallansToExcel(req.user.id, req.query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="material-purchase-challans-${new Date().toISOString().split("T")[0]}.xlsx"`
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};
