import { Router } from 'express';
import {
  listProducts,
  createOrUpdateProduct,
  deleteProduct,
  bulkImportProducts,
} from '../controllers/productController.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', listProducts);
router.post('/', requirePermission('canManageProducts'), createOrUpdateProduct);
router.put('/:id', requirePermission('canManageProducts'), createOrUpdateProduct);
router.delete('/:id', requirePermission('canManageProducts'), deleteProduct);
router.post('/bulk-import', requirePermission('canManageProducts'), bulkImportProducts);

export default router;
