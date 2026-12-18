import { Router } from 'express';
import { listCashEntries, createCashEntry, deleteCashEntry } from '../controllers/cashController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', listCashEntries);
router.post('/', createCashEntry);
router.delete('/:id', deleteCashEntry);

export default router;
