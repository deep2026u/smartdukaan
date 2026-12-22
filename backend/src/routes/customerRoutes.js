import { Router } from 'express';
import {
  listCustomers,
  createCustomer,
  collectUdhaarPayment,
  getCustomerLedger,
  listUdhaarTransactions,
} from '../controllers/customerController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', listCustomers);
router.get('/udhaar-transactions', listUdhaarTransactions);
router.post('/', createCustomer);
router.post('/:id/udhaar-payment', collectUdhaarPayment);
router.get('/:id/ledger', getCustomerLedger);

export default router;
