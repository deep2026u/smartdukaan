import { Router } from 'express';
import {
  listCustomers,
  createCustomer,
  collectUdhaarPayment,
  getCustomerLedger,
  listUdhaarTransactions,
} from '../controllers/customerController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', listCustomers);
router.get('/udhaar-transactions', listUdhaarTransactions);
router.post('/', requirePermission('canManageUdhaar'), createCustomer);
router.post('/:id/udhaar-payment', requirePermission('canManageUdhaar'), collectUdhaarPayment);
router.get('/:id/ledger', requirePermission('canManageUdhaar'), getCustomerLedger);

export default router;
