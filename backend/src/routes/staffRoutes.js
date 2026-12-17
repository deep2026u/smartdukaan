import { Router } from 'express';
import {
  listStaff,
  createStaff,
  updateStaff,
  deleteStaff,
  listActivityLogs,
} from '../controllers/staffController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireOwner);
router.get('/', listStaff);
router.post('/', createStaff);
router.put('/:id', updateStaff);
router.delete('/:id', deleteStaff);
router.get('/activity', listActivityLogs);

export default router;
