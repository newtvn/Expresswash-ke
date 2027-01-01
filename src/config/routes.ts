/**
 * Application routes configuration - all portal routes
 */
export const ROUTES = {
  // Public
  HOME: '/',
  SERVICES: '/services',
  PRICING: '/pricing',
  HOW_IT_WORKS: '/how-it-works',
  TRACK_ORDER: '/track',
  FAQ: '/faq',
  CONTACT: '/contact',

  // Auth
  SIGN_IN: '/sign-in',
  SIGN_UP: '/sign-up',
  FORGOT_PASSWORD: '/auth/forgot-password',
  OTP_VERIFICATION: '/auth/verify-otp',
  RESET_PASSWORD: '/auth/reset-password',

  // Customer Portal
  CUSTOMER_DASHBOARD: '/portal/dashboard',
  CUSTOMER_REQUEST_PICKUP: '/portal/request-pickup',
  CUSTOMER_ORDERS: '/portal/orders',
  CUSTOMER_ORDER_DETAILS: '/portal/orders/:id',
  CUSTOMER_FAVORITES: '/portal/favorites',
  CUSTOMER_ADDRESSES: '/portal/addresses',
  CUSTOMER_INVOICES: '/portal/invoices',
  CUSTOMER_PAYMENTS: '/portal/payments',
  CUSTOMER_LOYALTY: '/portal/loyalty',
  CUSTOMER_REFERRALS: '/portal/referrals',
  CUSTOMER_REVIEWS: '/portal/reviews',
  CUSTOMER_PROFILE: '/portal/profile',
  CUSTOMER_NOTIFICATIONS: '/portal/notifications',

  // Admin Portal
  ADMIN_DASHBOARD: '/admin/dashboard',
  ADMIN_QUOTES: '/admin/quotes',
  ADMIN_USERS: '/admin/users',
  ADMIN_USER_DETAIL: '/admin/users/:id',
  ADMIN_ORDERS: '/admin/orders',
  ADMIN_ORDER_DETAILS: '/admin/orders/:id',
  ADMIN_DRIVERS: '/admin/drivers',
  ADMIN_LIVE_DRIVERS: '/admin/drivers/live',
  ADMIN_CASH: '/admin/cash',
  ADMIN_ACCOUNTS: '/admin/accounts',
  ADMIN_INVOICES: '/admin/invoices',
  ADMIN_RECEIPTS: '/admin/receipts',
  ADMIN_APP_SETTINGS: '/admin/settings',
  ADMIN_BILLING: '/admin/billing',
  ADMIN_PROFIT_EXPENSE: '/admin/profit-expense',
  ADMIN_MARKETING: '/admin/marketing',
  ADMIN_LOYALTY: '/admin/loyalty',
  ADMIN_REVIEWS: '/admin/reviews',
  ADMIN_REPORTS: '/admin/reports',
  ADMIN_INVENTORY: '/admin/inventory',
  ADMIN_COMMUNICATIONS: '/admin/communications',
  ADMIN_SYSTEM_CONFIG: '/admin/system-config',
  ADMIN_SIGN_INS: '/admin/sign-ins',
  ADMIN_AUDIT_LOGS: '/admin/audit-logs',
  ADMIN_SYSTEM_LOGS: '/admin/system-logs',
  ADMIN_NOTIFICATIONS: '/admin/notifications',

  // Driver Portal
  DRIVER_DASHBOARD: '/driver/dashboard',
  DRIVER_AVAILABLE: '/driver/available',
  DRIVER_JOBS: '/driver/jobs',
  DRIVER_RECEIPTS: '/driver/receipts',
  DRIVER_CASH: '/driver/cash',
  DRIVER_NOTIFICATIONS: '/driver/notifications',

  // Warehouse Portal
  WAREHOUSE_INTAKE: '/warehouse/intake',
  WAREHOUSE_PROCESSING: '/warehouse/processing',
  WAREHOUSE_QC: '/warehouse/quality-control',
  WAREHOUSE_DISPATCH: '/warehouse/dispatch',

  NOT_FOUND: '*',
} as const;

export type RouteKey = keyof typeof ROUTES;
