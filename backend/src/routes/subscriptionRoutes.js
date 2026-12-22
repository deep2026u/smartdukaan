import { Router } from 'express';
import { getSubscription, upgradePlan } from '../controllers/subscriptionController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);
router.get('/', requireOwner, getSubscription);
router.post('/upgrade', requireOwner, upgradePlan);

export default router;
