import { Router } from 'express';
import {
  getQr,
  getRazorpay,
  listUnbilled,
  removeRazorpay,
  saveRazorpay,
  settleUnbilled,
  startQr,
  stopQr,
} from '../controllers/paymentController.js';
import { requireAuth, requireOwner, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/razorpay', requireOwner, getRazorpay);
router.put('/razorpay', requireOwner, saveRazorpay);
router.delete('/razorpay', requireOwner, removeRazorpay);
router.get('/unbilled', requireOwner, listUnbilled);
router.post('/unbilled/:ref/settle', requireOwner, settleUnbilled);
router.post('/qr', requirePermission('canBill'), startQr);
router.get('/qr/:ref', requirePermission('canBill'), getQr);
router.post('/qr/:ref/close', requirePermission('canBill'), stopQr);

export default router;
