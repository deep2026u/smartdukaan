import { Router } from 'express';
import {
  createTicket,
  getInbox,
  getSupportContact,
  replyToTicket,
} from '../controllers/supportController.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';

const router = Router();
router.get('/contact', getSupportContact);
router.use(requireAuth, requireOwner);
router.get('/inbox', getInbox);
router.post('/tickets', createTicket);
router.post('/tickets/:id/reply', replyToTicket);

export default router;
