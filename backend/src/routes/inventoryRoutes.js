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
router.get('/suppliers', listSuppliers);
router.post('/suppliers', requirePermission('canManageProducts'), createSupplier);
router.get('/movements', listMovements);
router.post('/adjust', requirePermission('canManageProducts'), recordStockMovement);

export default router;
