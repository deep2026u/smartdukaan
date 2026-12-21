import { Router } from 'express';
import { adminLogin, adminMe, adminLogout } from '../controllers/adminAuthController.js';
import { getAdminDashboard } from '../controllers/adminAnalyticsController.js';
import {
  listAllShops,
  getShopDetails,
  updateShopStatus,
  listAllUsers,
  updateUserStatus,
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
  listAuditLogs,
  getPlatformSettings,
  updatePlatformSettings,
} from '../controllers/adminOpsController.js';
import { requireSuperAdmin } from '../middleware/auth.js';

const router = Router();

// Simple in-memory rate limiter for Super Admin login (max 12 attempts per 15 min per IP)
const loginAttempts = new Map();
function rateLimitAdminLogin(req, res, next) {
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').toString().split(',')[0].trim();
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(ip) || { count: 0, start: now };
  if (now - entry.start > windowMs) {
    entry.count = 0;
    entry.start = now;
  }
  entry.count += 1;
  loginAttempts.set(ip, entry);
  if (entry.count > 12) {
    return res.status(429).json({ message: 'Too many login attempts. Please wait 15 minutes.' });
  }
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

// Shops & Owners/Users
router.get('/shops', listAllShops);
router.get('/shops/:businessId', getShopDetails);
router.patch('/shops/:businessId/status', updateShopStatus);
router.post('/shops/:businessId/subscription', assignShopSubscription);

router.get('/users', listAllUsers);
router.patch('/users/:id/status', updateUserStatus);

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

// Audit Logs (read-only immutable trail) & Platform Settings
router.get('/audit-logs', listAuditLogs);
router.get('/settings', getPlatformSettings);
router.put('/settings', updatePlatformSettings);

export default router;
