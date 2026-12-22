import { Router } from 'express';
import { listBills, syncBills, returnBill } from '../controllers/billController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', listBills);
router.post('/sync', requirePermission('canBill'), syncBills);
router.post('/:id/return', requirePermission('canBill'), returnBill);

export default router;
