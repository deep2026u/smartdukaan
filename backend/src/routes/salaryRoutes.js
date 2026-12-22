import { Router } from 'express';
import {
  addSalaryEntry,
  deleteSalaryEntry,
  getSalaryMonth,
  markAttendance,
  setSalaryRate,
} from '../controllers/salaryController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireOwner);
router.get('/', getSalaryMonth);
router.delete('/entries/:id', deleteSalaryEntry);
router.put('/:staffId/rate', setSalaryRate);
router.put('/:staffId/attendance', markAttendance);
router.post('/:staffId/entries', addSalaryEntry);

export default router;
