import { Router } from 'express';
import {
  listSuppliers,
  createSupplier,
  listMovements,
  recordStockMovement,
} from '../controllers/inventoryController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/suppliers', requirePermission('canManageProducts'), listSuppliers);
router.post('/suppliers', requirePermission('canManageProducts'), createSupplier);
router.get('/movements', requirePermission('canManageProducts'), listMovements);
router.post('/adjust', requirePermission('canManageProducts'), recordStockMovement);

export default router;
