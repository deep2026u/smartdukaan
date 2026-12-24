import { Router } from 'express';
import { registerShop, login, getMe } from '../controllers/authController.js';
import {
  askRecoveryEmail,
  changePassword,
  confirmRecoveryEmail,
  forgotPassword,
  getRecovery,
  resetPassword,
} from '../controllers/recoveryController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.post('/register', registerShop);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.get('/me', requireAuth, getMe);
router.post('/change-password', requireAuth, requireOwner, changePassword);
router.get('/recovery-email', requireAuth, requireOwner, getRecovery);
router.post('/recovery-email', requireAuth, requireOwner, askRecoveryEmail);
router.post('/recovery-email/confirm', requireAuth, requireOwner, confirmRecoveryEmail);

export default router;
