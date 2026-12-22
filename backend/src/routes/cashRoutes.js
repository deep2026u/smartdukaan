import { Router } from 'express';
import { listCashEntries, createCashEntry, deleteCashEntry } from '../controllers/cashController.js';
import { requireAuth, requireOwner, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', requirePermission('canViewReports'), listCashEntries);
router.post('/', requirePermission('canViewReports'), createCashEntry);
router.delete('/:id', requireOwner, deleteCashEntry);

export default router;
