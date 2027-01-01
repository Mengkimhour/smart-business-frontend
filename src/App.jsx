import { HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { I18nProvider, useI18n } from "./i18n/index.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";
import { ToastProvider } from "./components/ui/Toast.jsx";
import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import { SettingsProvider } from "./context/SettingsContext.jsx";
import { CurrencyProvider } from "./context/CurrencyContext.jsx";
import { LayoutThemeProvider } from "./context/LayoutThemeContext.jsx";
import { AppLayout } from "./components/layout/AppLayout.jsx";
import { BrandMark } from "./components/layout/Brand.jsx";
import { Button, ErrorState, Spinner } from "./components/ui/index.js";
import { errorKey } from "./services/api.js";
import { visibleNavigation } from "./config/navigation.js";

import LoginPage from "./pages/auth/LoginPage.jsx";
import GoogleCallbackPage from "./pages/auth/GoogleCallbackPage.jsx";
import LandingPage from "./pages/public/LandingPage.jsx";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/auth/PasswordPages.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import ProductsPage from "./pages/ProductsPage.jsx";
import { CategoriesPage, BrandsPage, SuppliersPage, CustomersPage, BranchesPage } from "./pages/SimpleResourcePages.jsx";
import POSPage from "./pages/POSPage.jsx";
import OrdersPage from "./pages/OrdersPage.jsx";
import PurchasesPage from "./pages/PurchasesPage.jsx";
import InventoryPage from "./pages/InventoryPage.jsx";
import ExpensesPage from "./pages/ExpensesPage.jsx";
import UsersPage from "./pages/UsersPage.jsx";
import RolesPage from "./pages/RolesPage.jsx";
import ReportsPage from "./pages/ReportsPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import { USE_MOCK } from "./services/api.js";
import InvitationPage from "./pages/auth/InvitationPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import { ForbiddenPage, NotFoundPage } from "./pages/ErrorPages.jsx";

function FullScreenLoader() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background" role="status" aria-live="polite">
      <BrandMark size="lg" />
      <Spinner />
      <p className="text-sm text-fg-muted">{t("common.loading")}</p>
    </div>
  );
}

/** The saved session could not be checked: keep it and offer to try again. */
function SessionCheckFailed() {
  const { t } = useI18n();
  const { restore, restoreError, logout } = useAuth();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6">
      <BrandMark size="lg" />
      <ErrorState title={t("auth.sessionCheckFailed")} description={t(errorKey(restoreError))} onRetry={restore} />
      <Button variant="link" size="sm" onClick={logout}>
        {t("auth.logout")}
      </Button>
    </div>
  );
}

function RequireAuth({ children }) {
  const { isAuthenticated, initializing, restoreError } = useAuth();
  const location = useLocation();
  if (initializing) return <FullScreenLoader />;
  if (!isAuthenticated && restoreError) return <SessionCheckFailed />;
  // Signed-out visitors hitting the root see the public landing page; deep links go to login and return afterwards
  if (!isAuthenticated) return location.pathname === "/" ? <Navigate to="/landing" replace /> : <Navigate to="/login" state={{ from: location }} replace />;
  return children;
}

/** Public pages redirect signed-in users to the dashboard. */
function PublicOnly({ children }) {
  const { isAuthenticated, initializing } = useAuth();
  if (initializing) return <FullScreenLoader />;
  return isAuthenticated ? <Navigate to="/" replace /> : children;
}

/** Permission gate — renders an in-place 403 page when access is denied. */
function Guard({ permission, children }) {
  const { can } = useAuth();
  return can(permission) ? children : <ForbiddenPage />;
}

/** Start page: the dashboard, or the first page that this user may open. */
function HomePage() {
  const { can } = useAuth();
  if (can("dashboard.view")) return <DashboardPage />;
  const first = visibleNavigation(can)[0]?.items[0];
  return <Navigate to={first ? first.path : "/profile"} replace />;
}

const ROUTES = [
  { path: "products", permission: "products.view", element: <ProductsPage /> },
  { path: "categories", permission: "categories.view", element: <CategoriesPage /> },
  { path: "brands", permission: "brands.view", element: <BrandsPage /> },
  { path: "customers", permission: "customers.view", element: <CustomersPage /> },
  { path: "suppliers", permission: "suppliers.view", element: <SuppliersPage /> },
  { path: "sales", permission: ["sales.view", "sales.create"], element: <POSPage /> },
  { path: "orders", permission: "orders.view", element: <OrdersPage /> },
  { path: "purchases", permission: "purchases.view", element: <PurchasesPage /> },
  { path: "inventory", permission: "inventory.view", element: <InventoryPage /> },
  { path: "expenses", permission: "expenses.view", element: <ExpensesPage /> },
  { path: "users", permission: "users.view", element: <UsersPage /> },
  { path: "roles", permission: "roles.view", element: <RolesPage /> },
  { path: "branches", permission: "branches.view", element: <BranchesPage /> },
  { path: "reports", permission: "reports.view", element: <ReportsPage /> },
  { path: "settings", permission: "settings.view", element: <SettingsPage /> },
];

export default function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <SettingsProvider>
            <CurrencyProvider>
            <LayoutThemeProvider>
            <HashRouter>
              <Routes>
                <Route path="/landing" element={<PublicOnly><LandingPage /></PublicOnly>} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
                {!USE_MOCK && <Route path="/invitation" element={<InvitationPage />} />}
                <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
                <Route path="/reset-password" element={<PublicOnly><ResetPasswordPage /></PublicOnly>} />
                <Route
                  path="/"
                  element={
                    <RequireAuth>
                      <AppLayout />
                    </RequireAuth>
                  }
                >
                  <Route
                    index
                    element={<HomePage />}
                  />
                  {ROUTES.map((r) => (
                    <Route key={r.path} path={r.path} element={<Guard permission={r.permission}>{r.element}</Guard>} />
                  ))}
                  <Route path="profile" element={<ProfilePage />} />
                  <Route path="access-denied" element={<ForbiddenPage />} />
                  <Route path="403" element={<ForbiddenPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </HashRouter>
            </LayoutThemeProvider>
            </CurrencyProvider>
          </SettingsProvider>
        </AuthProvider>
      </ToastProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}
