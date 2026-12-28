import {
  getCourierExpensesRepo,
  getCourierExpenseByIdRepo,
  createCourierExpenseRepo,
  updateCourierExpenseRepo,
  deleteCourierExpenseRepo,
  downloadSellerShippingOrdersRepo,
  uploadCourierExpenseSheetRepo,
} from "../repositories/courierExpense.repository.js";

export const getCourierExpensesService = (userId, query) =>
  getCourierExpensesRepo(userId, query);

export const getCourierExpenseByIdService = (userId, id) =>
  getCourierExpenseByIdRepo(userId, id);

export const createCourierExpenseService = (userId, payload, preparedBy) =>
  createCourierExpenseRepo(userId, payload, preparedBy);

export const updateCourierExpenseService = (userId, id, payload) =>
  updateCourierExpenseRepo(userId, id, payload);

export const deleteCourierExpenseService = (userId, id) =>
  deleteCourierExpenseRepo(userId, id);

export const downloadSellerShippingOrdersService = (userId, courierPartner) =>
  downloadSellerShippingOrdersRepo(userId, courierPartner);

export const uploadCourierExpenseSheetService = (
  userId,
  courierPartner,
  fileBuffer,
  preparedBy
) => uploadCourierExpenseSheetRepo(userId, courierPartner, fileBuffer, preparedBy);
