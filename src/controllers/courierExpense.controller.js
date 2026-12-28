import {
  getCourierExpensesService,
  getCourierExpenseByIdService,
  createCourierExpenseService,
  updateCourierExpenseService,
  deleteCourierExpenseService,
  downloadSellerShippingOrdersService,
  uploadCourierExpenseSheetService,
} from "../services/courierExpense.service.js";

export const getCourierExpenses = async (req, res, next) => {
  try {
    const data = await getCourierExpensesService(req.user.id, req.query);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getCourierExpenseById = async (req, res, next) => {
  try {
    const data = await getCourierExpenseByIdService(req.user.id, req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const createCourierExpense = async (req, res, next) => {
  try {
    const preparedBy = req.user?.fullName || req.user?.email || null;
    const data = await createCourierExpenseService(req.user.id, req.body, preparedBy);
    return res.status(201).json({
      success: true,
      message: "Courier expense saved successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const updateCourierExpense = async (req, res, next) => {
  try {
    const data = await updateCourierExpenseService(req.user.id, req.params.id, req.body);
    return res.status(200).json({
      success: true,
      message: "Courier expense updated successfully.",
      data,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteCourierExpense = async (req, res, next) => {
  try {
    await deleteCourierExpenseService(req.user.id, req.params.id);
    return res.status(200).json({
      success: true,
      message: "Courier expense deleted.",
    });
  } catch (err) {
    next(err);
  }
};

export const downloadSellerShippingOrders = async (req, res, next) => {
  try {
    const { buffer, filename } = await downloadSellerShippingOrdersService(
      req.user.id,
      req.query.courierPartner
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

export const uploadCourierExpenseSheet = async (req, res, next) => {
  try {
    const preparedBy = req.user?.fullName || req.user?.email || null;
    const data = await uploadCourierExpenseSheetService(
      req.user.id,
      req.body?.courierPartner || req.query?.courierPartner,
      req.file?.buffer,
      preparedBy
    );
    return res.status(200).json({
      success: true,
      message: `Uploaded ${data.processed} courier expense(s) successfully.`,
      data,
    });
  } catch (err) {
    next(err);
  }
};
