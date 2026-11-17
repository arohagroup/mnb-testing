import { useEffect, useRef } from "react";
import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { AppLayout } from "@/components/layout";
import { LocationProvider } from "@/context/location-context";
import { AuthProvider, type PermissionKey, useStaffAuth } from "@/context/auth-context";
import { listenForFinancePostingUpdates, refreshFinancePostingQueries } from "@/lib/finance-query-sync";
import { clearChartOfAccountsSectionState, shouldResetSectionState } from "@/lib/chart-of-accounts-section-state";

import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
import CustomerOrder from "@/pages/customer-order";
import PosTerminal from "@/pages/pos-terminal";
import Dashboard from "@/pages/dashboard";
import DashboardOperations from "@/pages/dashboard-operations";
import Pos from "@/pages/pos";
import Tables from "@/pages/tables";
import RevenueReport from "@/pages/reports/revenue";
import OrdersReport from "@/pages/reports/orders";
import TablesReport from "@/pages/reports/tables-report";
import InventoryReport from "@/pages/reports/inventory";
import EInvoices from "@/pages/e-invoices";
import Quotations from "@/pages/quotations";
import ChartOfAccounts from "@/pages/finance/chart-of-accounts";
import GeneralLedger from "@/pages/finance/general-ledger";
import JournalEntries from "@/pages/finance/journal-entries";
import PurchaseEntry from "@/pages/procurement/purchase-entry";
import Timesheets from "@/pages/hr/timesheets";
import CompanyBranches from "@/pages/settings/company-branches";
import DeliverySettings from "@/pages/delivery/settings";
import RestaurantConfig from "@/pages/settings/restaurant-config";
import PaymentMethodsSettings from "@/pages/settings/payment-methods";
import TaxVatSettings from "@/pages/settings/tax-vat";
import NotificationSettings from "@/pages/settings/notification-settings";
import ReportSales from "@/pages/reports/sales";
import ReportProcurement from "@/pages/reports/procurement";
import ReportHR from "@/pages/reports/hr-report";
import ReportFinancial from "@/pages/reports/financial";
import UserManagement from "@/pages/admin/users";
import RolesPermissions from "@/pages/admin/roles";
import ActivityLogs from "@/pages/admin/logs";
import SystemSettings from "@/pages/admin/system-settings";
import LoyaltyProgram from "@/pages/crm/loyalty";
import MembershipPlans from "@/pages/crm/membership";
import CustomerFeedback from "@/pages/crm/feedback";
import TalabatIntegration from "@/pages/delivery/talabat";
import JahezIntegration from "@/pages/delivery/jahez";
import DeliveryOrders from "@/pages/delivery/orders";
import MenuSynchronization from "@/pages/delivery/menu-sync";
import DeliveryAnalytics from "@/pages/delivery/analytics";
import Vendors from "@/pages/procurement/vendors";
import Customers from "@/pages/crm/customers";
import Employees from "@/pages/hr/employees";
import Shifts from "@/pages/hr/shifts";
import CashClosing from "@/pages/finance/cash-closing";
import PettyCash from "@/pages/finance/petty-cash";
import FixedAssets from "@/pages/finance/fixed-assets";
import Recipes from "@/pages/inventory/recipes";
import Approvals from "@/pages/admin/approvals";
import RoleDashboards from "@/pages/dashboard-roles";
import SuperAdminRoleDashboards from "@/pages/dashboard-roles-super-admin";
import ProductMixAnalysis from "@/pages/analytics/product-mix";
import SalesReports from "@/pages/analytics/sales-reports";
import RevenueAnalytics from "@/pages/analytics/revenue-analytics";
import RestaurantPerformance from "@/pages/analytics/restaurant-performance";
import InventoryAnalytics from "@/pages/analytics/inventory-analytics";
import ExecutiveReports from "@/pages/analytics/executive-reports";

// Procurement
import PurchaseOrders from "@/pages/procurement/purchase-orders";
import GoodsReceiving from "@/pages/procurement/goods-receiving";
import GoodsReceiptNoteReturn from "@/pages/procurement/goods-receipt-note-return";
import VendorPayments from "@/pages/procurement/vendor-payments";
import PurchaseReturns from "@/pages/procurement/purchase-returns";
import SupplierActivity from "@/pages/procurement/supplier-activity";
import AllVendors from "@/pages/procurement/all-vendors";
import PayableReport from "@/pages/procurement/reports/payable";
import ReceiptsReport from "@/pages/procurement/reports/receipts";
import OrdersPoReport from "@/pages/procurement/reports/orders";
import SuppliersReport from "@/pages/procurement/reports/suppliers";

// Inventory
import StockTransfers from "@/pages/inventory/stock-transfers";
import Wastage from "@/pages/inventory/wastage";
import StockAdjustments from "@/pages/inventory/stock-adjustments";

// Production
import ProductionEntries from "@/pages/production/entries";

// Invoicing
import SalesReturns from "@/pages/invoicing/sales-returns";
import BackOfficeInvoice from "@/pages/invoicing/back-office-invoice";

// HR
import Payroll from "@/pages/hr/payroll";

// Finance
import CashierAdjustment from "@/pages/finance/cashier-adjustment";
import Expenses from "@/pages/finance/expenses";
import TrialBalance from "@/pages/finance/trial-balance";
import PnL from "@/pages/finance/pnl";
import BalanceSheet from "@/pages/finance/balance-sheet";
import Receivable from "@/pages/finance/receivable";
import AllCustomers from "@/pages/finance/all-customers";
import ReceiptVoucher from "@/pages/finance/receipt-voucher";
import Payable from "@/pages/finance/payable";
import CashBankLedger from "@/pages/finance/cash-bank-ledger";
import JournalRegister from "@/pages/finance/journal-register";
import RevenueManagement from "@/pages/finance/revenue";
import BankReconciliation from "@/pages/finance/bank";
import VatReports from "@/pages/finance/vat";
import OpeningBalances from "@/pages/settings/opening-balances";

// Reports
import InventoryLedger from "@/pages/reports/inventory-ledger";
import StockValuation from "@/pages/reports/stock-valuation";

// QR Ordering & KDS
import QROrdering from "@/pages/qr-ordering";
import KDS from "@/pages/kds";

// Inventory & Warehouse Management
import InventoryManagement from "@/pages/inventory/inventory-management";

// Procurement
import PurchaseRequests from "@/pages/procurement/purchase-requests";

// HR - new pages
import AttendanceManagement from "@/pages/hr/attendance";
import LeaveManagement from "@/pages/hr/leave-management";
import PerformanceTracking from "@/pages/hr/performance-tracking";

const queryClient = new QueryClient();

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

const pagePermissionRules: Array<[string, PermissionKey]> = [
  ["/admin", "admin"],
  ["/settings", "settings"],
  ["/delivery", "delivery"],
  ["/analytics", "analytics"],
  ["/finance", "finance"],
  ["/hr", "hr"],
  ["/crm", "crm"],
  ["/procurement", "procurement"],
  ["/reports", "reports"],
  ["/production", "inventory"],
  ["/inventory", "inventory"],
  ["/warehouse", "inventory"],
  ["/pos-terminal", "pos"],
  ["/pos", "menu"],
  ["/invoicing", "pos"],
  ["/tables", "pos"],
  ["/qr-ordering", "pos"],
  ["/kds", "pos"],
];

function permissionForPage(path: string): PermissionKey | undefined {
  return pagePermissionRules.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1];
}

function FullPageMessage({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="min-h-[100dvh] bg-slate-950 px-5 flex items-center justify-center">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-white p-8 text-center shadow-2xl">
        <img src={`${basePath}/images/logo.png`} alt="" className="h-16 w-16 object-contain mx-auto mb-5" />
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">{description}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}

function HomeRoute() {
  const { staff, can } = useStaffAuth();
  if (!staff) return <Login />;
  return <Redirect to={staff.role === "Super Admin" || can("executiveDashboard") ? "/dashboard" : "/dashboard/roles"} />;
}

function DashboardRoute() {
  const { staff, can } = useStaffAuth();
  return staff?.role === "Super Admin" || can("executiveDashboard") ? <Dashboard /> : <Redirect to="/dashboard/roles" />;
}

function RoleDashboardsRoute() {
  const { staff } = useStaffAuth();
  return staff?.role === "Super Admin" ? <SuperAdminRoleDashboards /> : <RoleDashboards />;
}

function ProtectedApplication() {
  const [location] = useLocation();
  const { isLoadingStaff, staff, error, can, canPath, logout } = useStaffAuth();
  const requiredPermission = permissionForPage(location);

  if (isLoadingStaff) {
    return <FullPageMessage title="Checking staff access" description="Loading your role, permissions, and branch assignment." />;
  }
  if (!staff && error && (error as Error & { code?: string }).code !== "UNAUTHENTICATED") {
    return (
      <FullPageMessage
        title="Restaurant access unavailable"
        description={error.message}
        action={
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800"
          >
            Sign out
          </button>
        }
      />
    );
  }
  if (!staff) return <Redirect to="/" />;
  const hasExplicitModuleAccess = staff.moduleAccess !== null && staff.moduleAccess !== undefined;
  const pageAllowed = hasExplicitModuleAccess
    ? canPath(location)
    : !requiredPermission || can(requiredPermission);
  if (!pageAllowed) {
    return (
      <FullPageMessage
        title="You do not have access to this module"
        description={`Your ${staff.role} role does not include this area. Contact a system administrator if your access needs to change.`}
        action={
          <button
            type="button"
            onClick={() => window.history.back()}
            className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Go back
          </button>
        }
      />
    );
  }

  return (
    <AppLayout>
      <AppRoutes />
    </AppLayout>
  );
}

function AppRoutes() {
  return (
    <Switch>
        <Route path="/dashboard/operations" component={DashboardOperations} />
        <Route path="/dashboard" component={DashboardRoute} />
        <Route path="/pos" component={Pos} />
        <Route path="/tables" component={Tables} />
        <Route path="/reports/revenue" component={RevenueReport} />
        <Route path="/reports/orders" component={OrdersReport} />
        <Route path="/reports/tables" component={TablesReport} />
        <Route path="/reports/inventory" component={InventoryReport} />
        <Route path="/invoicing/invoices" component={EInvoices} />
        <Route path="/invoicing/quotations" component={Quotations} />
        <Route path="/finance/chart-of-accounts" component={ChartOfAccounts} />
        <Route path="/finance/general-ledger" component={GeneralLedger} />
        <Route path="/finance/journal-entries" component={JournalEntries} />
        <Route path="/procurement/purchase-entry" component={PurchaseEntry} />
        <Route path="/hr/timesheets" component={Timesheets} />
        <Route path="/settings/company-branches" component={CompanyBranches} />
        <Route path="/delivery/settings" component={DeliverySettings} />
        <Route path="/procurement/vendors" component={Vendors} />
        <Route path="/crm/customers" component={Customers} />
        <Route path="/hr/employees" component={Employees} />
        <Route path="/hr/shifts" component={Shifts} />
        <Route path="/finance/cash-closing" component={CashClosing} />
        <Route path="/finance/petty-cash" component={PettyCash} />
        <Route path="/finance/fixed-assets" component={FixedAssets} />
        <Route path="/inventory/recipes" component={Recipes} />
        <Route path="/admin/approvals" component={Approvals} />
        <Route path="/dashboard/roles" component={RoleDashboardsRoute} />
        <Route path="/analytics/product-mix" component={ProductMixAnalysis} />
        <Route path="/analytics/sales" component={SalesReports} />
        <Route path="/analytics/revenue" component={RevenueAnalytics} />
        <Route path="/analytics/performance" component={RestaurantPerformance} />
        <Route path="/analytics/inventory" component={InventoryAnalytics} />
        <Route path="/analytics/executive" component={ExecutiveReports} />
        <Route path="/pos-terminal" component={PosTerminal} />

        {/* Procurement */}
        <Route path="/procurement/orders" component={PurchaseOrders} />
        <Route path="/procurement/receiving" component={GoodsReceiving} />
        <Route path="/procurement/receiving-return" component={GoodsReceiptNoteReturn} />
        <Route path="/procurement/vendor-payments" component={VendorPayments} />
        <Route path="/procurement/purchase-returns" component={PurchaseReturns} />
        <Route path="/procurement/supplier-activity" component={SupplierActivity} />
        <Route path="/procurement/all-vendors" component={AllVendors} />
        <Route path="/procurement/reports">{() => <Redirect to="/procurement/reports/payable" />}</Route>
        <Route path="/procurement/reports/payable" component={PayableReport} />
        <Route path="/procurement/reports/receipts" component={ReceiptsReport} />
        <Route path="/procurement/reports/orders" component={OrdersPoReport} />
        <Route path="/procurement/reports/suppliers" component={SuppliersReport} />

        {/* Inventory */}
        <Route path="/inventory/stock-transfers" component={StockTransfers} />
        <Route path="/inventory/wastage" component={Wastage} />
        <Route path="/inventory/stock-adjustments" component={StockAdjustments} />

        {/* Production */}
        <Route path="/production/entries" component={ProductionEntries} />

        {/* Invoicing */}
        <Route path="/invoicing/sales-returns" component={SalesReturns} />
        <Route path="/invoicing/back-office-invoice" component={BackOfficeInvoice} />

        {/* HR */}
        <Route path="/hr/payroll" component={Payroll} />

        {/* Finance */}
        <Route path="/finance/cashier-adjustment" component={CashierAdjustment} />
        <Route path="/finance/expenses" component={Expenses} />
        <Route path="/finance/trial-balance" component={TrialBalance} />
        <Route path="/finance/pnl" component={PnL} />
        <Route path="/finance/balance-sheet" component={BalanceSheet} />
        <Route path="/finance/receivable" component={Receivable} />
        <Route path="/finance/all-customers" component={AllCustomers} />
        <Route path="/finance/receipt-voucher" component={ReceiptVoucher} />
        <Route path="/finance/payable" component={Payable} />
        <Route path="/finance/cash-bank-ledger" component={CashBankLedger} />
        <Route path="/finance/journal-register" component={JournalRegister} />
        <Route path="/finance/revenue" component={RevenueManagement} />
        <Route path="/finance/bank" component={BankReconciliation} />
        <Route path="/finance/vat" component={VatReports} />
        <Route path="/finance/opening-balances" component={OpeningBalances} />

        {/* Reports */}
        <Route path="/reports/inventory-ledger" component={InventoryLedger} />
        <Route path="/reports/stock-valuation" component={StockValuation} />

        {/* QR Ordering & KDS */}
        <Route path="/qr-ordering" component={QROrdering} />
        <Route path="/kds" component={KDS} />

        {/* Inventory & Warehouse Management */}
        <Route path="/inventory" component={InventoryManagement} />
        <Route path="/warehouse" component={GoodsReceiving} />

        {/* Procurement - Purchase Requests */}
        <Route path="/procurement/requests" component={PurchaseRequests} />

        {/* Reports */}
        <Route path="/reports/sales" component={ReportSales} />
        <Route path="/reports/procurement" component={ReportProcurement} />
        <Route path="/reports/hr" component={ReportHR} />
        <Route path="/reports/financial" component={ReportFinancial} />

        {/* Settings */}
        <Route path="/settings/restaurant" component={RestaurantConfig} />
        <Route path="/settings/payments" component={PaymentMethodsSettings} />
        <Route path="/settings/tax" component={TaxVatSettings} />
        <Route path="/settings/notifications" component={NotificationSettings} />

        {/* Administration */}
        <Route path="/admin/users" component={UserManagement} />
        <Route path="/admin/roles" component={RolesPermissions} />
        <Route path="/admin/logs" component={ActivityLogs} />
        <Route path="/admin/settings" component={SystemSettings} />

        {/* CRM & Loyalty */}
        <Route path="/crm/loyalty" component={LoyaltyProgram} />
        <Route path="/crm/membership" component={MembershipPlans} />
        <Route path="/crm/feedback" component={CustomerFeedback} />

        {/* Delivery Integration Pages */}
        <Route path="/delivery/talabat" component={TalabatIntegration} />
        <Route path="/delivery/jahez" component={JahezIntegration} />
        <Route path="/delivery/orders" component={DeliveryOrders} />
        <Route path="/delivery/menu-sync" component={MenuSynchronization} />
        <Route path="/delivery/analytics" component={DeliveryAnalytics} />

        {/* HR - Attendance, Leave, Performance */}
        <Route path="/hr/attendance" component={AttendanceManagement} />
        <Route path="/hr/leaves" component={LeaveManagement} />
        <Route path="/hr/performance" component={PerformanceTracking} />

        <Route component={NotFound} />
    </Switch>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/customer-order" component={CustomerOrder} />
      <Route path="/" component={HomeRoute} />
      <Route path="/login" component={() => <Redirect to="/" />} />
      <Route path="/sign-in/*?" component={() => <Redirect to="/" />} />
      <Route path="/sign-up/*?" component={() => <Redirect to="/" />} />
      <Route component={ProtectedApplication} />
    </Switch>
  );
}

function FinanceQuerySync() {
  const queryClient = useQueryClient();
  const { staff } = useStaffAuth();

  useEffect(() => {
    if (!staff) return;
    return listenForFinancePostingUpdates(() => {
      void refreshFinancePostingQueries(queryClient);
    });
  }, [queryClient, staff?.id]);

  return null;
}

function ChartOfAccountsSectionStateLifecycle() {
  const [location] = useLocation();
  const normalizedLocation = location.split("?")[0].replace(/\/$/, "") || "/";
  const previousLocation = useRef(normalizedLocation);

  useEffect(() => {
    const previous = previousLocation.current;
    if (shouldResetSectionState(previous, normalizedLocation)) {
      clearChartOfAccountsSectionState();
    }
    previousLocation.current = normalizedLocation;
  }, [normalizedLocation]);

  return null;
}

function AppShell() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FinanceQuerySync />
        <ChartOfAccountsSectionStateLifecycle />
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
          <TooltipProvider>
            <LocationProvider>
              <Router />
            </LocationProvider>
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <AppShell />
    </WouterRouter>
  );
}

export default App;
