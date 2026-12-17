import { Router } from 'express';
import { listBills, syncBills, returnBill } from '../controllers/billController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', listBills);
router.post('/sync', syncBills);
router.post('/:id/return', returnBill);

export default router;
