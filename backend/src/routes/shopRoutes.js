import { Router } from 'express';
import { getShopProfile, updateShopProfile } from '../controllers/shopController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/profile', getShopProfile);
router.put('/profile', requireOwner, updateShopProfile);

export default router;
