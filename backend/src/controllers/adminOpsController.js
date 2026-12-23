import SupportTicket from '../models/SupportTicket.js';
import Announcement from '../models/Announcement.js';
import AuditLog from '../models/AuditLog.js';
import PlatformSetting from '../models/PlatformSetting.js';
import Shop from '../models/Shop.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import { logAdminAction } from './adminAuthController.js';
import { announcementReaches } from '../utils/announcements.js';
import { getSettings } from '../utils/platformSettings.js';
import { escapeRegex } from '../utils/validation.js';

/** Work waiting for the super admin, shown as numbers in the menu. */
export async function getWaitingCounts(_req, res, next) {
  try {
    const [shops, payments, tickets] = await Promise.all([
      Shop.countDocuments({ subscriptionStatus: 'pending' }),
      SubscriptionPayment.countDocuments({ status: 'pending' }),
      SupportTicket.countDocuments({ status: 'open' }),
    ]);
    res.json({ shops, payments, tickets });
  } catch (err) {
    next(err);
  }
}

export async function listTickets(req, res, next) {
  try {
    const { status = '', priority = '', search = '' } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (priority) filter.priority = priority;
    const q = escapeRegex(search);
    if (q) {
      filter.$or = [
        { ticketId: { $regex: q, $options: 'i' } },
        { shopName: { $regex: q, $options: 'i' } },
        { subject: { $regex: q, $options: 'i' } },
      ];
    }
    const tickets = await SupportTicket.find(filter).sort({ updatedAt: -1 }).limit(100).lean();
    res.json({ tickets });
  } catch (err) {
    next(err);
  }
}

export async function updateTicket(req, res, next) {
  try {
    const ticket = await SupportTicket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ message: 'Ticket not found' });

    const prevStatus = ticket.status;
    if (req.body.status) ticket.status = req.body.status;
    if (req.body.priority) ticket.priority = req.body.priority;
    if (req.body.assignedTo !== undefined) ticket.assignedTo = String(req.body.assignedTo).trim();
    if (req.body.reply && String(req.body.reply).trim()) {
      ticket.replies.push({
        senderRole: 'super_admin',
        senderName: req.admin.name,
        message: String(req.body.reply).trim(),
      });
      // Answered: now it is the owner's turn, unless a status was chosen
      if (!req.body.status && ['open', 'in_progress'].includes(ticket.status)) ticket.status = 'waiting';
    }
    await ticket.save();

    await logAdminAction(req, {
      action: 'TICKET_UPDATED',
      targetType: 'ticket',
      targetId: ticket.ticketId,
      details: `${ticket.ticketId}: ${prevStatus} → ${ticket.status}`,
    });

    res.json({ ticket });
  } catch (err) {
    next(err);
  }
}

export async function listAnnouncements(_req, res, next) {
  try {
    const announcements = await Announcement.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ announcements });
  } catch (err) {
    next(err);
  }
}

export async function createAnnouncement(req, res, next) {
  try {
    const { title, message, targetType = 'all', targetValue = '' } = req.body || {};
    if (!String(title || '').trim() || !String(message || '').trim()) {
      return res.status(400).json({ message: 'Title and message are required.' });
    }
    const target = targetType === 'all' ? '' : String(targetValue || '').trim();
    if (targetType !== 'all' && !target) {
      return res.status(400).json({ message: 'Choose who should get this announcement.' });
    }

    const shops = await Shop.find({}).select('businessId plan stateName city').lean();
    const sentCount = shops.filter((s) => announcementReaches({ targetType, targetValue: target }, s)).length;
    if (sentCount === 0) {
      return res.status(400).json({ message: 'No shop matches this choice, so nothing was sent.' });
    }

    const announcement = await Announcement.create({
      title: String(title).trim(),
      message: String(message).trim(),
      targetType,
      targetValue: target,
      createdByName: req.admin.name,
      sentCount,
    });

    await logAdminAction(req, {
      action: 'ANNOUNCEMENT_CREATED',
      targetType: 'announcement',
      targetId: String(announcement._id),
      details: `Sent "${announcement.title}" to ${sentCount} shop(s)`,
    });

    res.status(201).json({ announcement });
  } catch (err) {
    next(err);
  }
}

/** Takes an announcement back: owners stop seeing it. */
export async function deleteAnnouncement(req, res, next) {
  try {
    const announcement = await Announcement.findByIdAndDelete(req.params.id);
    if (!announcement) return res.status(404).json({ message: 'Announcement not found' });
    await logAdminAction(req, {
      action: 'ANNOUNCEMENT_DELETED',
      targetType: 'announcement',
      targetId: String(announcement._id),
      details: `Removed "${announcement.title}"`,
    });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function listAuditLogs(req, res, next) {
  try {
    const { action = '', targetType = '', page = 1, limit = 30 } = req.query;
    const filter = {};
    if (action) filter.action = action;
    if (targetType) filter.targetType = targetType;

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
    const safePage = Math.max(1, Number(page) || 1);

    const [total, items] = await Promise.all([
      AuditLog.countDocuments(filter),
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
    ]);

    res.json({ items, total, page: safePage, pages: Math.max(1, Math.ceil(total / safeLimit)) });
  } catch (err) {
    next(err);
  }
}

export async function getPlatformSettings(_req, res, next) {
  try {
    const settings = await getSettings();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
}

export async function updatePlatformSettings(req, res, next) {
  try {
    const allowedFields = [
      'supportEmail',
      'supportPhone',
      'showSupportContact',
      'allowNewRegistrations',
      'requireShopApproval',
      'defaultTrialDays',
      'stopWhenPlanEnds',
      'planGraceDays',
      'sessionTimeoutHours',
    ];
    const updates = {};
    for (const f of allowedFields) {
      if (req.body[f] !== undefined) updates[f] = req.body[f];
    }

    const next = { ...(await getSettings()).toObject(), ...updates };
    if (next.showSupportContact && !next.supportPhone && !next.supportEmail) {
      return res.status(400).json({ message: 'Enter a support phone or email before showing it to shops.' });
    }

    const prev = await PlatformSetting.findOne({ key: 'default' }).lean();
    const settings = await PlatformSetting.findOneAndUpdate(
      { key: 'default' },
      { $set: updates },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );

    await logAdminAction(req, {
      action: 'PLATFORM_SETTINGS_UPDATED',
      targetType: 'settings',
      targetId: 'default',
      details: `Updated fields: ${Object.keys(updates).join(', ')}`,
      previousValue: prev,
      newValue: updates,
    });

    res.json({ settings });
  } catch (err) {
    next(err);
  }
}
