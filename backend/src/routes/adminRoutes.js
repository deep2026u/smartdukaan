import { Router } from 'express';
import { adminLogin, adminMe, adminLogout } from '../controllers/adminAuthController.js';
import { getAdminDashboard } from '../controllers/adminAnalyticsController.js';
import {
  listAllShops,
  getShopDetails,
  updateShopStatus,
  listAllUsers,
  updateUserStatus,
  resetUserPassword,
  globalSearch,
} from '../controllers/adminShopController.js';
import {
  listPlans,
  upsertPlan,
  assignShopSubscription,
  listPayments,
  updatePaymentStatus,
} from '../controllers/adminBillingController.js';
import {
  listTickets,
  updateTicket,
  listAnnouncements,
  createAnnouncement,
  deleteAnnouncement,
  getWaitingCounts,
  listAuditLogs,
  getPlatformSettings,
  updatePlatformSettings,
} from '../controllers/adminOpsController.js';
import { requireSuperAdmin } from '../middleware/auth.js';
import { createAttemptLimiter } from '../utils/attemptLimiter.js';

const router = Router();

// Max 12 Super Admin login attempts per 15 minutes per visitor
const loginAttempts = createAttemptLimiter({ max: 12, windowMs: 15 * 60 * 1000 });
function rateLimitAdminLogin(req, res, next) {
  if (loginAttempts.isBlocked(req.ip)) {
    return res.status(429).json({ message: 'Too many login attempts. Please wait 15 minutes.' });
  }
  loginAttempts.hit(req.ip);
  next();
}

// Public Super Admin login only (NO public registration)
router.post('/auth/login', rateLimitAdminLogin, adminLogin);

// Protected Super Admin routes
router.use(requireSuperAdmin);
router.get('/auth/me', adminMe);
router.post('/auth/logout', adminLogout);

// Dashboard analytics (real DB records only)
router.get('/dashboard', getAdminDashboard);
router.get('/waiting', getWaitingCounts);

// Global search across shops, users, and payments
router.get('/search', globalSearch);

// Shops & Owners/Users
router.get('/shops', listAllShops);
router.get('/shops/:businessId', getShopDetails);
router.patch('/shops/:businessId/status', updateShopStatus);
router.post('/shops/:businessId/subscription', assignShopSubscription);

router.get('/users', listAllUsers);
router.patch('/users/:id/status', updateUserStatus);
router.post('/users/:id/reset-password', resetUserPassword);

// Plans & Payments
router.get('/plans', listPlans);
router.post('/plans', upsertPlan);
router.put('/plans/:code', upsertPlan);

router.get('/payments', listPayments);
router.patch('/payments/:id/status', updatePaymentStatus);

// Support & Announcements
router.get('/tickets', listTickets);
router.patch('/tickets/:id', updateTicket);

router.get('/announcements', listAnnouncements);
router.post('/announcements', createAnnouncement);
router.delete('/announcements/:id', deleteAnnouncement);

// Audit Logs (read-only immutable trail) & Platform Settings
router.get('/audit-logs', listAuditLogs);
router.get('/settings', getPlatformSettings);
router.put('/settings', updatePlatformSettings);

export default router;
