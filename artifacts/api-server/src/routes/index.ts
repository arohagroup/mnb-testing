import { Router, type IRouter } from "express";
import { runSeed } from "../seed";
import { logger } from "../lib/logger";
import {
  enforceBranchScope,
  requireModulePermission,
  requireStaffAuth,
} from "../middlewares/authorization";
if (process.env.NODE_ENV !== "production") {
  runSeed().catch((err) => logger.error({ err }, "Database seed failed"));
}
import healthRouter from "./health";
import authRouter, { publicAuthRouter } from "./auth";
import vendorsRouter from "./vendors";
import customersRouter from "./customers";
import employeesRouter from "./employees";
import expensesRouter from "./expenses";
import procurementRouter from "./procurement";
import invoicingRouter from "./invoicing";
import payrollRouter from "./payroll";
import menuRouter from "./menu";
import operationsRouter from "./operations";
import quotationsRouter from "./quotations";
import salesReturnsRouter from "./sales-returns";
import inventoryOpsRouter from "./inventory-ops";
import productionRouter from "./production";
import procurementEntriesRouter from "./procurement-entries";
import purchaseWorkspaceRouter from "./purchase-workspace";
import configRouter from "./config";
import financeRouter from "./finance";
import shiftsRouter from "./shifts";
import timesheetsRouter from "./timesheets";
import approvalsRouter from "./approvals";
import deliveryRouter from "./delivery";
import productMixRouter from "./product-mix";
import settingsRouter from "./settings";
import analyticsRouter from "./analytics";
import hrAttendanceRouter from "./hr-attendance";
import hrLeavesRouter from "./hr-leaves";
import hrPerformanceRouter from "./hr-performance";
import crmLoyaltyRouter from "./crm-loyalty";
import adminRouter from "./admin";
import reportsRouter from "./reports";
import settingsExtendedRouter from "./settings-extended";
import { inventoryUnitsRouter } from "./inventory-units";
import { inventoryCategoriesRouter } from "./inventory-categories";

const router: IRouter = Router();

router.use(healthRouter);
router.use(publicAuthRouter);
router.use(requireStaffAuth);
router.use(authRouter);
router.use(requireModulePermission);
router.use(enforceBranchScope);
router.use(inventoryUnitsRouter);
router.use(inventoryCategoriesRouter);
router.use(vendorsRouter);
router.use(customersRouter);
router.use(employeesRouter);
router.use(expensesRouter);
router.use(procurementRouter);
router.use(purchaseWorkspaceRouter);
router.use(invoicingRouter);
router.use(payrollRouter);
router.use(menuRouter);
router.use(operationsRouter);
router.use(quotationsRouter);
router.use(salesReturnsRouter);
router.use(inventoryOpsRouter);
router.use(productionRouter);
router.use(procurementEntriesRouter);
router.use(configRouter);
router.use(financeRouter);
router.use(shiftsRouter);
router.use(timesheetsRouter);
router.use(approvalsRouter);
router.use(deliveryRouter);
router.use(productMixRouter);
router.use(settingsRouter);
router.use(analyticsRouter);
router.use(hrAttendanceRouter);
router.use(hrLeavesRouter);
router.use(hrPerformanceRouter);
router.use(crmLoyaltyRouter);
router.use(adminRouter);
router.use(reportsRouter);
router.use(settingsExtendedRouter);

export default router;
