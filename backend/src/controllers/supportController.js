import crypto from 'crypto';
import Announcement from '../models/Announcement.js';
import Shop from '../models/Shop.js';
import SupportTicket from '../models/SupportTicket.js';
import { announcementReaches } from '../utils/announcements.js';
import { DAY_MS } from '../utils/plans.js';
import { getSettings } from '../utils/platformSettings.js';
import { badRequest, HttpError, isObjectId } from '../utils/validation.js';

const CATEGORIES = ['billing', 'technical', 'subscription', 'account', 'other'];
const MAX_OPEN_TICKETS = 5;
const MAX_REPLIES = 100;
const ANNOUNCEMENT_DAYS = 60;

function text(value, label, max) {
  const clean = String(value ?? '').trim();
  if (!clean) throw badRequest(`${label} is required`);
  if (clean.length > max) throw badRequest(`${label} can have at most ${max} letters`);
  return clean;
}

/** Public, because a suspended or waiting shop cannot sign in but still needs to reach support. */
export async function getSupportContact(_req, res, next) {
  try {
    const { showSupportContact, supportPhone, supportEmail } = await getSettings();
    res.json(showSupportContact ? { phone: supportPhone, email: supportEmail } : { phone: '', email: '' });
  } catch (err) {
    next(err);
  }
}

/** Everything the platform has sent this shop: announcements and answers to its requests. */
export async function getInbox(req, res, next) {
  try {
    const shop = await Shop.findOne({ businessId: req.businessId }).lean();
    const since = new Date(Math.max(new Date(shop.createdAt).getTime(), Date.now() - ANNOUNCEMENT_DAYS * DAY_MS));
    const [announcements, tickets] = await Promise.all([
      Announcement.find({ createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(200).lean(),
      SupportTicket.find({ businessId: req.businessId })
        .select('ticketId subject description status replies createdAt updatedAt')
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean(),
    ]);
    res.json({
      announcements: announcements
        .filter((a) => announcementReaches(a, shop))
        .slice(0, 20)
        .map(({ _id, title, message, createdAt }) => ({ _id, title, message, createdAt })),
      tickets,
    });
  } catch (err) {
    next(err);
  }
}

export async function createTicket(req, res, next) {
  try {
    const subject = text(req.body?.subject, 'Subject', 120);
    const description = text(req.body?.description, 'Message', 2000);
    const category = CATEGORIES.includes(req.body?.category) ? req.body.category : 'other';

    const open = await SupportTicket.countDocuments({
      businessId: req.businessId,
      status: { $nin: ['resolved', 'closed'] },
    });
    if (open >= MAX_OPEN_TICKETS) {
      throw new HttpError(429, 'You already have 5 open requests. Please reply on one of them.');
    }
    const shop = await Shop.findOne({ businessId: req.businessId }).select('name').lean();
    const ticket = await SupportTicket.create({
      ticketId: `TKT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      businessId: req.businessId,
      shopName: shop.name,
      ownerName: req.user.name,
      subject,
      description,
      category,
    });
    res.status(201).json({ ticket });
  } catch (err) {
    next(err);
  }
}

/** An owner's answer always brings the request back to the platform's open list. */
export async function replyToTicket(req, res, next) {
  try {
    const message = text(req.body?.message, 'Message', 2000);
    if (!isObjectId(req.params.id)) return res.status(404).json({ message: 'Request not found' });
    const ticket = await SupportTicket.findOneAndUpdate(
      { _id: req.params.id, businessId: req.businessId, [`replies.${MAX_REPLIES - 1}`]: { $exists: false } },
      {
        $push: { replies: { senderRole: 'owner', senderName: req.user.name, message } },
        $set: { status: 'open' },
      },
      { returnDocument: 'after' }
    );
    if (!ticket) return res.status(404).json({ message: 'Request not found' });
    res.json({ ticket });
  } catch (err) {
    next(err);
  }
}
