import { Router } from "express";
import { verifyJWT } from "../middleware/auth.middleware.js";
import {
  getNextSalesOrderNo,
  createSalesOrder,
  getAllSalesOrders,
  getSalesOrderById,
  updateSalesOrder,
  updateSalesOrderFulfillment,
  deleteSalesOrder,
  exportSalesOrders,
} from "../controllers/salesOrder.controller.js";

const router = Router();
router.use(verifyJWT);

router.get("/next-no", getNextSalesOrderNo);
router.get("/export", exportSalesOrders);

router.route("/")
  .get(getAllSalesOrders)
  .post(createSalesOrder);

router.patch("/:id/fulfillment", updateSalesOrderFulfillment);

router.route("/:id")
  .get(getSalesOrderById)
  .put(updateSalesOrder)
  .delete(deleteSalesOrder);

export default router;
