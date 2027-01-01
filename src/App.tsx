import { lazy, useEffect } from 'react';
import { Toaster as Sonner } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { LazyLoader } from '@/components/shared/LazyLoader';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary';
import { ProtectedRoute } from '@/components/shared/ProtectedRoute';
import { SessionTimeoutWarning } from '@/components/SessionTimeout';
import { UserRole } from '@/types';
import { getDefaultRouteForRole } from '@/config/permissions';
import { useAuthStore } from '@/stores/authStore';

/** Where the installed app opens: each person's own first page. */
function AppHome() {
  const { user, isAuthenticated, isLoading } = useAuthStore();
  if (isLoading) return null;
  return <Navigate to={isAuthenticated && user ? getDefaultRouteForRole(user.role) : '/sign-in'} replace />;
}

/** An old address goes to its new one and keeps what was asked for. */
function Moved({ to }: { to: string }) {
  const { search, state } = useLocation();
  return <Navigate to={`${to}${search}`} state={state} replace />;
}

/** Older links carry the tracking code after a question mark. */
function Track() {
  const { search } = useLocation();
  const { code } = useParams();
  const asked = new URLSearchParams(search).get('code')?.trim();
  if (asked && !code) return <Navigate to={`/track/${encodeURIComponent(asked)}`} replace />;
  return <TrackOrder />;
}

// Layouts
const PublicLayout = lazy(() => import('@/layouts/PublicLayout'));
const AdminLayout = lazy(() => import('@/layouts/AdminLayout'));
const CustomerLayout = lazy(() => import('@/layouts/CustomerLayout'));
const DriverLayout = lazy(() => import('@/layouts/DriverLayout'));
const WarehouseLayout = lazy(() => import('@/layouts/WarehouseLayout'));

// Public Pages
const Home = lazy(() => import('@/pages/public/Home'));
const ServicesDetail = lazy(() => import('@/pages/public/ServicesDetail'));
const PricingPage = lazy(() => import('@/pages/public/PricingPage'));
const TrackOrder = lazy(() => import('@/pages/public/TrackOrder'));
const FAQ = lazy(() => import('@/pages/public/FAQ'));
const Contact = lazy(() => import('@/pages/public/Contact'));
const PrivacyPolicy = lazy(() => import('@/pages/public/PrivacyPolicy'));
const TermsOfService = lazy(() => import('@/pages/public/TermsOfService'));
const HowItWorks = lazy(() => import('@/pages/public/HowItWorks'));
const FinanceLink = lazy(() => import('@/pages/public/FinanceLink'));

// Auth Pages
const SignIn = lazy(() => import('@/pages/auth/SignIn'));
const SignUp = lazy(() => import('@/pages/auth/SignUp'));
const ForgotPassword = lazy(() => import('@/pages/auth/ForgotPassword'));
const OTPVerification = lazy(() => import('@/pages/auth/OTPVerification'));
const ResetPassword = lazy(() => import('@/pages/auth/ResetPassword'));

// Admin Pages
const AdminDashboard = lazy(() => import('@/pages/admin/Dashboard'));
const UserManagement = lazy(() => import('@/pages/admin/UserManagement'));
const OrderManagement = lazy(() => import('@/pages/admin/OrderManagement'));
const DriverManagement = lazy(() => import('@/pages/admin/DriverManagement'));
const BillingFinancials = lazy(() => import('@/pages/admin/BillingFinancials'));
const ProfitExpense = lazy(() => import('@/pages/admin/ProfitExpense'));
const MarketingCampaigns = lazy(() => import('@/pages/admin/MarketingCampaigns'));
const LoyaltyManagement = lazy(() => import('@/pages/admin/LoyaltyManagement'));
const ReviewsModeration = lazy(() => import('@/pages/admin/ReviewsModeration'));
const ReportsAnalytics = lazy(() => import('@/pages/admin/ReportsAnalytics'));
const Inventory = lazy(() => import('@/pages/admin/Inventory'));
const Communications = lazy(() => import('@/pages/admin/Communications'));
const SystemConfig = lazy(() => import('@/pages/admin/SystemConfig'));
const AuditLogs = lazy(() => import('@/pages/admin/AuditLogs'));
const SignIns = lazy(() => import('@/pages/admin/SignIns'));
const SystemLogs = lazy(() => import('@/pages/admin/SystemLogs'));
const PricingManagement = lazy(() => import('@/pages/admin/PricingManagement'));
const RequestedQuotes = lazy(() => import('@/pages/admin/RequestedQuotes'));
const HolidayCalendar = lazy(() => import('@/pages/admin/HolidayCalendar'));
const AdminPromotions = lazy(() => import('@/pages/admin/Promotions'));
const UserDetail = lazy(() => import('@/pages/admin/UserDetail'));
const NotificationCenter = lazy(() => import('@/pages/admin/NotificationCenter'));
const Accounts = lazy(() => import('@/pages/admin/Accounts'));
const AdminInvoices = lazy(() => import('@/pages/admin/AdminInvoices'));
const AdminSettings = lazy(() => import('@/pages/admin/AdminSettings'));
const Receipts = lazy(() => import('@/pages/admin/Receipts'));
const LiveDrivers = lazy(() => import('@/pages/admin/LiveDrivers'));
const DriverDetails = lazy(() => import('@/pages/admin/DriverDetails'));
const CashHandIns = lazy(() => import('@/pages/admin/CashHandIns'));
const ReceiptRecord = lazy(() => import('@/pages/admin/ReceiptRecord'));

// Customer Pages
const CustomerDashboard = lazy(() => import('@/pages/customer/Dashboard'));
const RequestPickup = lazy(() => import('@/pages/customer/RequestPickup'));
const OrderHistory = lazy(() => import('@/pages/customer/OrderHistory'));
const OrderDetails = lazy(() => import('@/pages/customer/OrderDetails'));
const FavoriteItems = lazy(() => import('@/pages/customer/FavoriteItems'));
const Addresses = lazy(() => import('@/pages/customer/Addresses'));
const CustomerInvoices = lazy(() => import('@/pages/customer/Invoices'));
const PaymentHistory = lazy(() => import('@/pages/customer/PaymentHistory'));
const LoyaltyRewards = lazy(() => import('@/pages/customer/LoyaltyRewards'));
const Referrals = lazy(() => import('@/pages/customer/Referrals'));
const CustomerReviews = lazy(() => import('@/pages/customer/Reviews'));
const Profile = lazy(() => import('@/pages/customer/Profile'));
const Notifications = lazy(() => import('@/pages/customer/Notifications'));
const OrderLive = lazy(() => import('@/pages/customer/OrderLive').then((page) => ({ default: page.OrderLive })));
const PayOrder = lazy(() => import('@/pages/customer/PayOrder').then((page) => ({ default: page.PayOrder })));
const PaymentResult = lazy(() => import('@/pages/customer/PaymentResult').then((page) => ({ default: page.PaymentResult })));
const InvoiceDetails = lazy(() => import('@/pages/customer/InvoiceDetails').then((page) => ({ default: page.InvoiceDetails })));
const ReviewOrder = lazy(() => import('@/pages/customer/ReviewOrder').then((page) => ({ default: page.ReviewOrder })));

// Driver Pages
const DriverDashboard = lazy(() => import('@/pages/driver/Dashboard'));
const AvailableOrders = lazy(() => import('@/pages/driver/Available'));
const DriverJobs = lazy(() => import('@/pages/driver/Jobs'));
const DriverJobPage = lazy(() => import('@/pages/driver/Job'));
const DriverReceipts = lazy(() => import('@/pages/driver/Receipts').then((page) => ({ default: page.Receipts })));
const NewReceipt = lazy(() => import('@/pages/driver/Receipts').then((page) => ({ default: page.NewReceipt })));
const ReceiptDetails = lazy(() => import('@/pages/driver/Receipts').then((page) => ({ default: page.ReceiptDetails })));
const CashCollection = lazy(() => import('@/pages/driver/CashCollection'));
const DriverNotifications = lazy(() => import('@/pages/driver/Notifications'));

// Warehouse Pages
const ItemIntake = lazy(() => import('@/pages/warehouse/ItemIntake'));
const Processing = lazy(() => import('@/pages/warehouse/Processing'));
const QualityControl = lazy(() => import('@/pages/warehouse/QualityControl'));
const DispatchQueue = lazy(() => import('@/pages/warehouse/DispatchQueue'));

// 404
const NotFound = lazy(() => import('@/pages/NotFound'));

// Query client with optimized caching strategy
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes default (increased from 2 min)
      gcTime: 10 * 60 * 1000, // 10 minutes garbage collection
      refetchOnWindowFocus: false, // Disable aggressive refetching (was causing unnecessary requests)
      refetchOnReconnect: true, // Refetch on network reconnection
      retry: 1, // Retry failed requests once
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000), // Exponential backoff
    },
    mutations: {
      retry: 0, // Don't retry mutations automatically
      onError: (error) => {
        // Global error handling for mutations
        console.error('Mutation error:', error);
      },
    },
  },
});

const App = () => {
  const initSession = useAuthStore((s) => s.initSession);
  useEffect(() => { initSession(); }, [initSession]);

  return (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Sonner />
      <ErrorBoundary>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <SessionTimeoutWarning />
          <LazyLoader>
            <Routes>
            {/* Public Routes */}
            <Route element={<PublicLayout />}>
              <Route path="/" element={<Home />} />
              <Route path="/services" element={<ServicesDetail />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/how-it-works" element={<HowItWorks />} />
              <Route path="/track" element={<Track />} />
              <Route path="/track/:code" element={<Track />} />
              <Route path="/finance" element={<FinanceLink />} />
              <Route path="/faq" element={<FAQ />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsOfService />} />
            </Route>

            {/* Auth Routes (no layout wrapper - standalone pages) */}
            <Route path="/app" element={<AppHome />} />
            <Route path="/sign-in" element={<SignIn />} />
            <Route path="/sign-up" element={<SignUp />} />
            <Route path="/auth/forgot-password" element={<ForgotPassword />} />
            <Route path="/auth/verify-otp" element={<OTPVerification />} />
            <Route path="/auth/reset-password" element={<ResetPassword />} />

            {/* Legacy auth redirects */}
            <Route path="/auth/signin" element={<Moved to="/sign-in" />} />
            <Route path="/signin" element={<Moved to="/sign-in" />} />
            <Route path="/login" element={<Moved to="/sign-in" />} />
            <Route path="/auth/signup" element={<Moved to="/sign-up" />} />
            <Route path="/signup" element={<Moved to="/sign-up" />} />

            {/* Legacy path redirects */}
            <Route path="/customer" element={<Navigate to="/portal/dashboard" replace />} />
            <Route path="/customer/*" element={<Navigate to="/portal/dashboard" replace />} />

            {/* Admin Portal */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={[UserRole.ADMIN, UserRole.SUPER_ADMIN]}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/admin/dashboard" replace />} />
              <Route
                path="dashboard"
                element={
                  <ErrorBoundary>
                    <AdminDashboard />
                  </ErrorBoundary>
                }
              />
              <Route path="quotes" element={<RequestedQuotes />} />
              <Route path="users" element={<UserManagement />} />
              <Route path="users/:id" element={<UserDetail />} />
              <Route
                path="orders"
                element={
                  <ErrorBoundary>
                    <OrderManagement />
                  </ErrorBoundary>
                }
              />
              <Route
                path="orders/:id"
                element={
                  <ErrorBoundary>
                    <OrderDetails />
                  </ErrorBoundary>
                }
              />
              <Route path="drivers" element={<DriverManagement />} />
              <Route path="drivers/live" element={<LiveDrivers />} />
              <Route path="drivers/:driver" element={<DriverDetails />} />
              <Route path="cash" element={<CashHandIns />} />
              <Route path="billing" element={<BillingFinancials />} />
              <Route path="profit-expense" element={<ProfitExpense />} />
              <Route path="marketing" element={<MarketingCampaigns />} />
              <Route path="loyalty" element={<LoyaltyManagement />} />
              <Route path="reviews" element={<ReviewsModeration />} />
              <Route
                path="reports"
                element={
                  <ErrorBoundary>
                    <ReportsAnalytics />
                  </ErrorBoundary>
                }
              />
              <Route path="reports/:report" element={<ReportsAnalytics />} />
              <Route path="inventory" element={<Inventory />} />
              <Route path="communications" element={<Communications />} />
              <Route path="system-config" element={<SystemConfig />} />
              <Route path="sign-ins" element={<SignIns />} />
              <Route path="audit-logs" element={<AuditLogs />} />
              <Route path="system-logs" element={<SystemLogs />} />
              <Route path="notifications" element={<NotificationCenter />} />
              <Route path="pricing" element={<PricingManagement />} />
              <Route path="holidays" element={<HolidayCalendar />} />
              <Route path="promotions" element={<AdminPromotions />} />
              <Route path="accounts" element={<Accounts />} />
              <Route path="accounts/:section" element={<Accounts />} />
              <Route path="invoices" element={<AdminInvoices />} />
              <Route path="invoices/:invoice" element={<InvoiceDetails />} />
              <Route path="settings" element={<AdminSettings />} />
              <Route path="receipts" element={<Receipts />} />
              <Route path="receipts/:receipt" element={<ReceiptRecord />} />
            </Route>

            {/* Customer Portal */}
            <Route
              path="/portal"
              element={
                <ProtectedRoute allowedRoles={[UserRole.CUSTOMER, UserRole.ADMIN, UserRole.SUPER_ADMIN]}>
                  <CustomerLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/portal/dashboard" replace />} />
              <Route
                path="dashboard"
                element={
                  <ErrorBoundary>
                    <CustomerDashboard />
                  </ErrorBoundary>
                }
              />
              <Route
                path="request-pickup"
                element={<Moved to="/portal/request-pickup/items" />}
              />
              <Route
                path="request-pickup/:step"
                element={
                  <ErrorBoundary>
                    <RequestPickup />
                  </ErrorBoundary>
                }
              />
              <Route
                path="orders"
                element={
                  <ErrorBoundary>
                    <OrderHistory />
                  </ErrorBoundary>
                }
              />
              <Route
                path="orders/:id"
                element={
                  <ErrorBoundary>
                    <OrderDetails />
                  </ErrorBoundary>
                }
              />
              <Route path="orders/:order/live" element={<OrderLive />} />
              <Route path="orders/:order/pay" element={<PayOrder />} />
              <Route path="orders/:order/review" element={<ReviewOrder />} />
              <Route path="favorites" element={<FavoriteItems />} />
              <Route path="addresses" element={<Addresses />} />
              <Route path="invoices" element={<CustomerInvoices />} />
              <Route path="invoices/:invoice" element={<InvoiceDetails />} />
              <Route path="payments" element={<PaymentHistory />} />
              <Route path="payments/:payment" element={<PaymentResult />} />
              <Route path="loyalty" element={<LoyaltyRewards />} />
              <Route path="referrals" element={<Referrals />} />
              <Route path="reviews" element={<CustomerReviews />} />
              <Route path="profile" element={<Profile />} />
              <Route path="notifications" element={<Notifications />} />
            </Route>

            {/* Driver Portal */}
            <Route
              path="/driver"
              element={
                <ProtectedRoute allowedRoles={[UserRole.DRIVER, UserRole.ADMIN, UserRole.SUPER_ADMIN]}>
                  <DriverLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/driver/dashboard" replace />} />
              <Route path="dashboard" element={<DriverDashboard />} />
              <Route path="available" element={<AvailableOrders />} />
              <Route path="jobs" element={<DriverJobs />} />
              <Route path="jobs/:stop" element={<DriverJobPage />} />
              <Route path="receipts" element={<DriverReceipts />} />
              <Route path="receipts/new" element={<NewReceipt />} />
              <Route path="receipts/:receipt" element={<ReceiptDetails />} />
              {['route', 'orders', 'pickup-delivery'].map((old) => (
                <Route key={old} path={old} element={<Moved to="/driver/jobs" />} />
              ))}
              <Route path="cash" element={<CashCollection />} />
              <Route path="notifications" element={<DriverNotifications />} />
            </Route>

            {/* Warehouse Portal */}
            <Route
              path="/warehouse"
              element={
                <ProtectedRoute allowedRoles={[UserRole.WAREHOUSE_STAFF, UserRole.ADMIN, UserRole.SUPER_ADMIN]}>
                  <WarehouseLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Moved to="/warehouse/intake" />} />
              <Route path="intake" element={<ItemIntake />} />
              <Route path="intake/:order" element={<ItemIntake />} />
              <Route path="processing" element={<Processing />} />
              <Route path="quality-control" element={<QualityControl />} />
              <Route path="quality-control/:order" element={<QualityControl />} />
              <Route path="quality" element={<Moved to="/warehouse/quality-control" />} />
              <Route path="dispatch" element={<DispatchQueue />} />
            </Route>

            {/* 404 Catch-all */}
            <Route path="*" element={<NotFound />} />
            </Routes>
          </LazyLoader>
        </BrowserRouter>
      </ErrorBoundary>
    </TooltipProvider>
  </QueryClientProvider>
  );
};

export default App;
