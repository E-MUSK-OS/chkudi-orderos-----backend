import {
  getOrderDeskSummaryService,
  getOrderDeskLotsService,
  createOrderDeskLotService,
  updateOrderDeskLotSelectionService,
  deleteOrderDeskLotService,
} from "../services/materialOrderDesk.service.js";

export const getOrderDeskSummary = async (req, res, next) => {
  try {
    const data = await getOrderDeskSummaryService(req.user.id, req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getOrderDeskLots = async (req, res, next) => {
  try {
    const data = await getOrderDeskLotsService(req.user.id, req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const createOrderDeskLot = async (req, res, next) => {
  try {
    const data = await createOrderDeskLotService(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Lot created successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateOrderDeskLotSelection = async (req, res, next) => {
  try {
    const data = await updateOrderDeskLotSelectionService(req.user.id, req.body);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const deleteOrderDeskLot = async (req, res, next) => {
  try {
    const data = await deleteOrderDeskLotService(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Lot deleted successfully.",
      data,
    });
  } catch (error) {
    next(error);
  }
};
