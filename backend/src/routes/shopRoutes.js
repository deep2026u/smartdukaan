import { Router } from 'express';
import { getShopProfile, registerDevice, updateShopProfile } from '../controllers/shopController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/profile', getShopProfile);
router.post('/device', registerDevice);
router.put('/profile', requireOwner, updateShopProfile);

export default router;
